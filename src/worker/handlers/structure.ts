import { lstatSync, realpathSync, statSync } from 'node:fs';
import { withReadHandle } from '../../core/read-handle.js';
import { normalizeTestGlob } from '../../tools/schema.js';
import { isAbsolute, posix, relative, resolve } from 'node:path';
import { typeCoverage as summarizeCoverage } from '../../analysis/type-coverage.js';
import { duplicateCode } from '../../analysis/duplicate-code.js';
import { importCycles } from '../../analysis/import-cycles.js';
import { packageEntries, reachable, type Root, type CoverageGap, type Binding } from '../../analysis/unused-symbols.js';
import { coupling } from '../../analysis/coupling.js';
import { compileLayerRules, violatesLayerOrder } from '../../analysis/layer-rules.js';
import { physicalRootLookup, type ModuleFact, type ModuleGraph, type ProjectHost, type TestReference } from '../../compiler/project.js';
import { errorCodeOf } from '../../core/error-codes.js';
import { ownerMap, NoOwnerError } from '../../core/ownership.js';
import { USAGE_DEFAULT_CAP } from '../../core/results.js';
import { MAX_CAP, MAX_NODE_CAP, capList } from '../../core/caps.js';
import { LineIndex } from '../../core/position.js';
import { assertWithinRoot, normalizePath, parentDir, PathEscapeError, pathKey } from '../../core/paths.js';
import { echo, InvalidArgumentError, InvalidTsconfigError, LineOutOfRangeError } from '../../core/request-errors.js';
import { buildKindNamer, type KindNamer } from '../../core/syntax-kind-names.js';
import type { TsModule, TsNode } from '../../compiler/ts-types.js';
import {
  assertIsFile, assertOwnerHealthy, healthy, hitFactory, readerOf, refreshProjects, sourceOf,
  type Handler, type WorkerRequest, type WorkerState,
} from '../context.js';

// `more` = direct children of this node that overlap the region but are NOT shown (depth limit or
// node cap), so an omission is always visible on the node that owns it.
export type TreeNode = { kind: string; line: number; endLine: number; text?: string; more?: number; children?: TreeNode[] };

const MAX_DEPTH = 20;
const DEFAULT_DEPTH = 3;
const DEFAULT_NODE_CAP = 300;

const NAMERS = new WeakMap<object, KindNamer>();
function namerFor(ts: TsModule): KindNamer {
  let namer = NAMERS.get(ts);
  if (!namer) {
    namer = buildKindNamer(ts.SyntaxKind);
    NAMERS.set(ts, namer);
  }
  return namer;
}

function intArg(name: string, raw: unknown, fallback: number, min: number, max: number): number {
  const v = raw === undefined ? fallback : Number(raw);
  if (!Number.isInteger(v) || v < min || v > max) {
    throw new InvalidArgumentError(`${name} must be an integer in [${min}, ${max}]; got ${String(raw)}`);
  }
  return v;
}

function distinctAliases(candidates: string[]): string[] {
  return [...new Map(candidates.map((name) => [pathKey(name), name])).values()];
}

function uniqueAlias(file: string, candidates: string[]): string | undefined {
  if (candidates.length > 1) {
    throw new InvalidArgumentError(`Ambiguous path ${echo(file)}. Use an exact spelling: ${candidates.join(', ')}`);
  }
  return candidates[0];
}

function graphRequest(state: WorkerState, req: WorkerRequest) {
  const { projects, topology, failed } = refreshProjects(state);
  const configs = new Map(topology.map(({ path }) => [pathKey(path), path]));
  const owners = ownerMap(projects, (host) => host.node.fileNames);
  let aliases: ReturnType<typeof physicalRootLookup> | undefined;
  const configuredRoots = (file: string) => {
    if (owners.has(pathKey(file))) return [file];
    assertIsFile(file);
    if (!aliases) {
      const roots = new Map<string, string>();
      for (const host of projects) {
        for (const root of host.node.fileNames) {
          if (!roots.has(pathKey(root))) roots.set(pathKey(root), root);
        }
      }
      aliases = physicalRootLookup(roots.values());
    }
    return distinctAliases(aliases(file));
  };
  const owner = (file: string) => {
    const match = uniqueAlias(file, configuredRoots(file));
    return match === undefined ? undefined : owners.get(pathKey(match));
  };
  const missingOwner = (file: string) => new NoOwnerError(file, projects.map((p) => p.node.path));
  const files = new Map((req.files as string[] | undefined)?.map((file) => [pathKey(file), file]));
  const cap = intArg('cap', req.cap, USAGE_DEFAULT_CAP, 1, MAX_CAP);
  let project: string | undefined;
  if (typeof req.project === 'string') {
    project = configs.get(pathKey(req.project)) ??
      uniqueAlias(req.project, distinctAliases(physicalRootLookup(configs.values())(req.project)));
    if (!project) throw new InvalidArgumentError(`Unknown project ${echo(req.project)}`);
  }
  return { projects, topology, failed, owners, configuredRoots, owner, files, project, cap, missingOwner };
}

function failedStatus(path: string): 'missing' | 'broken' {
  try {
    statSync(path);
    return 'broken';
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'broken';
  }
}

function externalLookup(state: WorkerState) {
  const root = parentDir(state.tsconfigPath);
  const external = new Map<string, boolean>();
  const isExternal = (file: string) => {
    if (!external.has(file)) {
      try {
        assertWithinRoot(file, root);
        external.set(file, false);
      } catch (error) {
        if (!(error instanceof PathEscapeError)) throw error;
        external.set(file, true);
      }
    }
    return external.get(file)!;
  };
  return isExternal;
}

function inRootFirst<T>(state: WorkerState, rows: T[], path: (row: T, isExternal: (file: string) => boolean) => string): T[] {
  const isExternal = externalLookup(state);
  return partitionByContainment(rows, (row) => isExternal(path(row, isExternal)));
}

function partitionByContainment<T>(rows: T[], outsideRoot: (row: T) => boolean): T[] {
  const inside: T[] = [];
  const outside: T[] = [];
  for (const row of rows) {
    (outsideRoot(row) ? outside : inside).push(row);
  }
  return [...inside, ...outside];
}

function projectGraph(state: WorkerState, req: WorkerRequest) {
  const request = graphRequest(state, req);
  const counts = new Map(request.projects.map((p) => [p.node.path, 0]));
  for (const host of request.owners.values()) counts.set(host.node.path, counts.get(host.node.path)! + 1);
  const broken = new Set(request.failed.map((f) => f.project));
  const rows = request.topology.map(({ path, references }) => {
    const incomplete = broken.has(path);
    return {
      project: path, references, incomplete,
      ownedFiles: counts.get(path) ?? (incomplete ? null : 0),
      status: incomplete ? failedStatus(path) : 'healthy' as const,
    };
  });
  const selected = new Set<string>();
  for (const file of request.files.values()) {
    const host = request.owner(file);
    if (!host) throw request.missingOwner(file);
    selected.add(host.node.path);
  }
  const filtered = rows.filter((row) =>
    (!request.project || row.project === request.project) && (!selected.size || selected.has(row.project)));
  return {
    ...capList(inRootFirst(state, filtered, (row) => row.project), request.cap),
    projects: rows.map((row) => row.project),
    failed: request.failed,
    incomplete: request.failed.length > 0,
  };
}

function sourceRequest<T>(state: WorkerState, req: WorkerRequest, extract: (host: ProjectHost) => T) {
  const request = graphRequest(state, req);
  const graphs = new Map<string, T>();
  const failures = new Map<string, unknown>();
  // A read can discover a project failure while loading members or while scanning
  // the selected sources. Drop that project's entire result in either case.
  const collect = <R>(project: string, read: () => R) => {
    try {
      return read();
    } catch (error) {
      graphs.delete(project);
      failures.set(project, error);
      request.failed.push({ project, code: errorCodeOf(error), message: error instanceof Error ? error.message : String(error) });
      if (request.project === project) throw error;
    }
  };
  for (const host of healthy(state, request.projects)) {
    const project = host.node.path;
    const graph = collect(project, () => extract(host));
    if (graph !== undefined) graphs.set(project, graph);
  }
  if (request.project) {
    const detail = state.broken?.get(request.project);
    if (detail !== undefined) throw new InvalidTsconfigError(request.project, detail);
    if (failures.has(request.project)) throw failures.get(request.project);
  }
  const checkOwner = (host: (typeof request.projects)[number]) => {
    assertOwnerHealthy(state, host);
    if (failures.has(host.node.path)) throw failures.get(host.node.path);
  };
  return { ...request, graphs, checkOwner, collect };
}

function moduleRequest(state: WorkerState, req: WorkerRequest) {
  return sourceRequest(state, req, (host) => host.moduleGraph());
}

type ModuleRequest = ReturnType<typeof moduleRequest>;
type SourceRequest = ReturnType<typeof sourceRequest>;

function selectSources(request: ModuleRequest) {
  const { graphs, project, files } = request;
  checkModuleOwners(request);
  assertSourceCoverage(request);

  const matched = new Set<string>();
  const selection = new Map<string, Set<string>>();
  for (const [name, graph] of graphs) {
    if (project && name !== project) continue;
    const selected = new Set<string>();
    for (const [key, file] of files) {
      const source = graph.sources.get(key) ?? uniqueAlias(file, distinctAliases(graph.aliases(file)));
      if (source) {
        matched.add(key);
        selected.add(pathKey(source));
      }
    }
    selection.set(name, selected);
  }
  for (const [key, file] of files) {
    if (!matched.has(key)) throw request.missingOwner(file);
  }
  return selection;
}

function moduleCoverage(request: ModuleRequest) {
  const incompleteProjects = [...request.graphs].filter(([, graph]) => graph.incomplete).map(([project]) => project);
  return {
    projects: [...request.graphs.keys()],
    failed: request.failed,
    incompleteProjects,
    incomplete: request.failed.length > 0 || incompleteProjects.length > 0,
  };
}

type Site = { source: string; start: number };

function compareSites(a: Site, b: Site) {
  const left = pathKey(a.source);
  const right = pathKey(b.source);
  return left < right ? -1 : left > right ? 1 : a.start - b.start;
}

function moduleDependencies(state: WorkerState, req: WorkerRequest) {
  const request = moduleRequest(state, req);
  const facts: ModuleFact[] = [];
  for (const [project, selected] of selectSources(request)) {
    const graph = request.graphs.get(project)!;
    const rows = graph.facts.filter((fact) => !request.files.size || selected.has(pathKey(fact.source)));
    rows.sort(compareSites);
    for (const row of rows) facts.push(row);
  }
  return {
    ...capList(inRootFirst(state, facts, (fact) => fact.source), request.cap),
    ...moduleCoverage(request),
  };
}

function assertSourceCoverage(request: SourceRequest) {
  // Only an explicitly selected healthy empty config can answer without a host.
  // Otherwise, if every host failed, surface the first failure in graph order.
  if (!request.graphs.size && !request.project) request.checkOwner(request.projects[0]!);
}

function checkOwners(request: SourceRequest, file: string) {
  const roots = request.configuredRoots(file);
  const owners = new Set(roots.map((root) => request.owners.get(pathKey(root))!));
  for (const host of request.projects) {
    if (owners.has(host)) request.checkOwner(host);
  }
  return roots;
}

function checkModuleOwners(request: ModuleRequest) {
  for (const [key, file] of request.files) {
    const roots = checkOwners(request, file);
    // An exact import-only source can distinguish otherwise ambiguous configured roots.
    // Each selected Program still has to resolve its own spelling independently.
    if (roots.length > 1) {
      const exact = [...request.graphs].some(([project, graph]) =>
        (!request.project || project === request.project) && graph.sources.has(key));
      if (!exact) uniqueAlias(file, roots);
    }
  }
}

type Target = { kind: 'member'; key: string } | { kind: 'absent' } | { kind: 'ambiguous' };

function resolveTarget(graph: ModuleGraph, target: string): Target {
  const key = pathKey(target);
  if (graph.sources.has(key)) return { kind: 'member', key };
  const candidates = distinctAliases(graph.aliases(target));
  if (candidates.length > 1) {
    graph.incomplete = true;
    return { kind: 'ambiguous' };
  }
  return candidates.length ? { kind: 'member', key: pathKey(candidates[0]!) } : { kind: 'absent' };
}

function markUnknownEdges(graph: ModuleGraph, fact: ModuleFact) {
  if (fact.resolution === 'unresolved' || fact.resolution === 'nonliteral') graph.incomplete = true;
}

function projectAdjacency(graph: ModuleGraph, mode: 'runtime' | 'all' | 'coupling') {
  const adjacency = new Map<string, Set<string>>();
  const libraries = new Map<string, Map<string, string>>();
  for (const key of graph.sources.keys()) adjacency.set(key, new Set());
  for (const fact of graph.facts) {
    if (mode === 'coupling') markUnknownEdges(graph, fact);
    if (fact.resolution !== 'file' || (fact.typeOnly && mode === 'runtime')) continue;
    const source = pathKey(fact.source);
    const target = resolveTarget(graph, fact.target);
    if (target.kind === 'member') {
      adjacency.get(source)!.add(target.key);
    } else if (mode === 'coupling' && target.kind === 'absent' && fact.externalLibrary) {
      let dependencies = libraries.get(source);
      if (!dependencies) {
        dependencies = new Map();
        libraries.set(source, dependencies);
      }
      dependencies.set(pathKey(fact.target), fact.target);
    }
  }
  return { adjacency, libraries };
}

function projectCycles(graph: ModuleGraph, includeTypeOnly: boolean) {
  const { adjacency } = projectAdjacency(graph, includeTypeOnly ? 'all' : 'runtime');
  const groups = importCycles(adjacency);
  for (const group of groups) group.sort();
  groups.sort(([a], [b]) => a! < b! ? -1 : a! > b! ? 1 : 0);
  return groups;
}

function findCircularImports(state: WorkerState, req: WorkerRequest) {
  const request = moduleRequest(state, req);
  const selection = selectSources(request);
  const rows = [];
  for (const [project, graph] of request.graphs) {
    const groups = projectCycles(graph, req.includeTypeOnly === true);
    const selected = selection.get(project);
    if (!selected) continue;
    for (const group of groups) {
      if (request.files.size && !group.some((key) => selected.has(key))) continue;
      const files = group.map((key) => graph.sources.get(key)!);
      rows.push({ project, files, incomplete: graph.incomplete });
    }
  }
  const ordered = inRootFirst(state, rows, ({ files }, isExternal) =>
    files.find((file) => !isExternal(file)) ?? files[0]!);
  return { ...capList(ordered, request.cap), ...moduleCoverage(request) };
}

function checkLayerViolations(state: WorkerState, req: WorkerRequest) {
  const rules = compileLayerRules(req.layers);
  const request = moduleRequest(state, req);
  const selection = selectSources(request);
  const root = parentDir(state.tsconfigPath);
  const rows = [];
  for (const [project, graph] of request.graphs) {
    const selected = selection.get(project);
    const layers = new Map<string, number>();
    if (selected) {
      for (const [key, file] of graph.sources) {
        // A cross-drive relative path is absolute on Windows. Keep its module components.
        const modulePath = normalizePath(relative(root, file)).replace(/^[A-Z]:\//, '');
        const layer = rules.classify(modulePath);
        if (layer !== undefined) layers.set(key, layer);
      }
    }

    const seen = new Set<string>();
    const violations = [];
    for (const fact of graph.facts) {
      markUnknownEdges(graph, fact);
      if (fact.resolution !== 'file') continue;
      const resolved = resolveTarget(graph, fact.target);
      const source = pathKey(fact.source);
      if (!selected || resolved.kind !== 'member' || (request.files.size && !selected.has(source))) continue;
      const target = resolved.key;
      const sourceLayer = layers.get(source);
      const targetLayer = layers.get(target);
      if (!violatesLayerOrder(sourceLayer, targetLayer)) continue;
      const site = JSON.stringify([source, fact.start, fact.length, target]);
      if (seen.has(site)) continue;
      seen.add(site);
      violations.push({ fact, target: graph.sources.get(target)!, sourceLayer: sourceLayer!, targetLayer: targetLayer! });
    }
    violations.sort((a, b) => compareSites(a.fact, b.fact));
    for (const { fact, target, sourceLayer, targetLayer } of violations) {
      const { source, kind, typeOnly, specifier, start, length, line, character, src } = fact;
      rows.push({
        project, source, target, sourceLayer, targetLayer, kind, typeOnly, specifier,
        start, length, line, character, src, incomplete: graph.incomplete,
      });
    }
  }
  return {
    ...capList(inRootFirst(state, rows, (row) => row.source), request.cap),
    unmatchedLayerPatterns: [...rules.unmatched],
    ...moduleCoverage(request),
  };
}

function getCouplingMetrics(state: WorkerState, req: WorkerRequest) {
  const request = moduleRequest(state, req);
  const selection = selectSources(request);
  const rows = [];
  for (const [project, graph] of request.graphs) {
    const { adjacency, libraries } = projectAdjacency(graph, 'coupling');
    const metrics = coupling(adjacency);
    const selected = selection.get(project);
    if (!selected) continue;
    for (const key of [...metrics.keys()].sort()) {
      if (request.files.size && !selected.has(key)) continue;
      const dependencies = libraries.get(key);
      const externalDependencies = dependencies ? [...dependencies.keys()].sort().map((id) => dependencies.get(id)!) : [];
      rows.push({
        project, source: graph.sources.get(key)!, ...metrics.get(key)!, externalDependencies, incomplete: graph.incomplete,
      });
    }
  }
  return {
    ...capList(inRootFirst(state, rows, (row) => row.source), request.cap),
    ...moduleCoverage(request),
  };
}

type Sources = { sources: Map<string, string>; aliases(file: string): string[] };

function selectFiles(
  request: SourceRequest & { graphs: Map<string, Sources> }, eligible: { has(key: string): boolean },
  acceptsAlias: (key: string, project: string) => boolean,
) {
  const selected = new Set<string>();
  for (const [key, file] of request.files) {
    if (eligible.has(key)) {
      selected.add(key);
      continue;
    }
    const aliases: string[] = [];
    for (const [name, graph] of request.graphs) {
      for (const alias of graph.aliases(file)) {
        if (acceptsAlias(pathKey(alias), name)) aliases.push(alias);
      }
    }
    const match = uniqueAlias(file, distinctAliases(aliases));
    if (!match) throw request.missingOwner(file);
    selected.add(pathKey(match));
  }
  return selected;
}

type Endpoint = 'test' | 'production';

function testClassifier(state: WorkerState, raw: unknown) {
  if (raw === undefined) {
    return (file: string) => {
      const parts = normalizePath(file).split('/');
      const leaf = parts.pop()!;
      return parts.includes('__tests__') || leaf.includes('.test.') || leaf.includes('.spec.');
    };
  }
  if (!Array.isArray(raw) || !raw.length) throw new InvalidArgumentError('testGlobs must be a nonempty array');
  const patterns = new Set<string>();
  for (const item of raw) {
    const pattern = typeof item === 'string' ? normalizeTestGlob(item) : undefined;
    if (!pattern) throw new InvalidArgumentError('testGlobs accepts only positive relative patterns with *, ? and whole-component **');
    patterns.add(pattern);
  }
  const root = parentDir(state.tsconfigPath);
  return (file: string) => {
    const spelling = normalizePath(relative(root, file));
    if (isAbsolute(spelling)) return false;
    for (const pattern of patterns) if (posix.matchesGlob(spelling, pattern)) return true;
    return false;
  };
}

function compareText(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareReferences(a: TestReference, b: TestReference) {
  return compareText(pathKey(a.test), pathKey(b.test)) || a.start - b.start || a.length - b.length ||
    compareText(pathKey(a.production), pathKey(b.production)) || compareText(a.kind, b.kind) ||
    compareText(a.symbol ?? '', b.symbol ?? '') || compareText(a.identity, b.identity);
}

function testRelation(host: ProjectHost, isTest: (file: string) => boolean, isExternal: (file: string) => boolean) {
  const graph = host.testReferences(isTest);
  const pairs = new Set<string>();
  for (const fact of graph.references) pairs.add(JSON.stringify([pathKey(fact.test), pathKey(fact.production)]));
  for (const site of graph.facts) {
    markUnknownEdges(graph, site);
    if (site.resolution !== 'file') continue;
    const target = resolveTarget(graph, site.target);
    if (target.kind !== 'member') continue;
    const production = graph.sources.get(target.key)!;
    if (isTest(production) || pairs.has(JSON.stringify([pathKey(site.source), target.key]))) continue;
    graph.references.push({
      test: site.source, production, start: site.start, length: site.length,
      kind: 'import-only', symbol: null, identity: '',
    });
  }
  graph.references.sort(compareReferences);
  const external = new Set<string>();
  for (const fact of graph.references) if (isExternal(fact.test)) external.add(fact.test);
  return { ...graph, host, external };
}

function testReferences(state: WorkerState, req: WorkerRequest, endpoint: Endpoint) {
  const isTest = testClassifier(state, req.testGlobs);
  const request = sourceRequest(state, req, (host) => testRelation(host, isTest, externalLookup(state)));
  for (;;) {
    for (const file of request.files.values()) checkOwners(request, file);
    assertSourceCoverage(request);
    const eligible = new Set<string>();
    for (const graph of request.graphs.values()) for (const key of graph.sources.keys()) eligible.add(key);
    const selected = selectFiles(request, eligible, (key) => eligible.has(key));
    const seen = new Set<string>();
    const rows: (TestReference & { project: string })[] = [];
    for (const [project, graph] of request.graphs) {
      if (request.project && request.project !== project) continue;
      for (const fact of graph.references) {
        if (selected.size && !selected.has(pathKey(fact[endpoint]))) continue;
        const key = JSON.stringify([pathKey(fact.test), pathKey(fact.production), fact.start, fact.length, fact.kind, fact.identity]);
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push({ ...fact, project });
      }
    }
    const ordered = partitionByContainment(rows, (fact) => request.graphs.get(fact.project)!.external.has(fact.test));
    const { items, ...counts } = capList(ordered, request.cap);
    const renderers = new Map<string, ReturnType<typeof hitFactory>>();
    const rendered = [];
    for (const fact of items) {
      const { test, production, project, kind, symbol } = fact;
      const hit = request.collect(project, () => {
        let render = renderers.get(project);
        if (!render) {
          render = hitFactory();
          renderers.set(project, render);
        }
        const { file, ...location } = render(request.graphs.get(project)!.host, test, fact.start, fact.length);
        return { test: file, production, project, kind, symbol, ...location };
      });
      if (!hit) break;
      rendered.push(hit);
    }
    // A failed renderer removed its graph. Re-select before refilling the cap.
    if (rendered.length === items.length) return { items: rendered, ...counts, ...moduleCoverage(request) };
  }
}

export type RawTestReferences = ReturnType<typeof testReferences>;

function propertySelection(request: SourceRequest & { graphs: Map<string, Sources> }, globalExact = false) {
  const { graphs, project, files, owners } = request;
  for (const file of files.values()) checkOwners(request, file);
  assertSourceCoverage(request);

  // Assign ownership across all hosts before intersecting with the project filter.
  const eligible = new Map<string, string>();
  for (const [name, graph] of graphs) {
    for (const key of graph.sources.keys()) {
      const owner = owners.get(key);
      if (!eligible.has(key) && (!owner || owner.node.path === name)) eligible.set(key, name);
    }
  }
  if (project && !globalExact) {
    for (const [key, name] of eligible) {
      if (name !== project) eligible.delete(key);
    }
  }

  const selected = selectFiles(request, eligible, (key, name) => eligible.get(key) === name);

  const allEligible = project && globalExact ? new Map(eligible) : eligible;
  if (project && globalExact) {
    for (const [key, name] of eligible) {
      if (name !== project) eligible.delete(key);
    }
  }
  return { eligible, allEligible, selected };
}

function propertyRows<T extends { source: string; start: number; length: number }>(
  state: WorkerState, req: WorkerRequest,
  extract: (host: ProjectHost) => Sources & { facts: T[] }, globalExact: boolean,
) {
  const request = sourceRequest(state, req, extract);
  const { graphs, files, failed } = request;
  const { eligible, selected } = propertySelection(request, globalExact);
  const rows = [];
  for (const [name, graph] of graphs) {
    const facts = graph.facts.filter(({ source }) => {
      const key = pathKey(source);
      return eligible.get(key) === name && (!files.size || selected.has(key));
    });
    facts.sort(compareSites);
    for (const [i, fact] of facts.entries()) {
      const previous = facts[i - 1];
      if (previous && compareSites(previous, fact) === 0 && previous.length === fact.length) continue;
      rows.push({ project: name, ...fact });
    }
  }
  return {
    ...capList(inRootFirst(state, rows, (row) => row.source), request.cap),
    projects: [...graphs.keys()], failed, incomplete: failed.length > 0,
  };
}

function packageManifest(file: string, root: string) {
  let stat;
  try {
    stat = lstatSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  if (!stat.isFile()) return null;
  assertWithinRoot(file, root);
  return withReadHandle(file, (opened, read) => {
    if (!opened.isFile() || opened.dev !== stat.dev || opened.ino !== stat.ino) return null;
    const value: unknown = JSON.parse(read().toString('utf8').replace(/^\uFEFF/, ''));
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
  });
}

function packageRoots(
  root: string, graphs: Map<string, ReturnType<ProjectHost['unusedSymbols']>>, coverage: CoverageGap[],
) {
  const directories = new Map([[pathKey(root), root]]);
  for (const [project, graph] of graphs) {
    for (const file of [project, ...graph.sources.values()]) {
      let dir = parentDir(file);
      while (!directories.has(pathKey(dir))) {
        if (dir.split('/').some((part) => part.toLowerCase() === 'node_modules')) break;
        try {
          assertWithinRoot(dir, root);
        } catch {
          break;
        }
        directories.set(pathKey(dir), dir);
        const parent = parentDir(dir);
        if (parent === dir) break;
        dir = parent;
      }
    }
  }
  const roots: Root[] = [];
  for (const dir of directories.values()) {
    const manifest = normalizePath(resolve(dir, 'package.json'));
    let data;
    try {
      assertWithinRoot(dir, root);
      data = packageManifest(manifest, root);
    } catch {
      data = null;
    }
    if (data === undefined) continue;
    if (!data) {
      coverage.push({ manifest, reason: 'invalid-manifest' });
      continue;
    }
    const paths = new Map<string, Root[]>();
    const add = (project: string, path: string, source: string) => {
      const name = normalizePath(relative(dir, path));
      if (name.startsWith('../') || name === '..' || name.includes(':')) return;
      const members = paths.get(name) ?? [];
      members.push({ project, source, role: 'public', origin: 'package' });
      paths.set(name, members);
    };
    for (const [project, graph] of graphs) {
      for (const source of graph.sources.values()) {
        try {
          assertWithinRoot(source, root);
        } catch {
          continue;
        }
        add(project, source, source);
      }
    }
    const direct = new Set(paths.keys());
    for (const [project, graph] of graphs) {
      for (const { path, sources } of graph.outputs?.values() ?? []) {
        if (direct.has(normalizePath(relative(dir, path)))) continue;
        for (const source of sources) add(project, path, source);
      }
    }
    for (const entry of packageEntries(manifest, data, paths, coverage)) roots.push(entry);
  }
  return roots;
}

function physicalIdentity() {
  const physical = new Map<string, string>();
  const identity = (file: string) => {
    const key = pathKey(file);
    if (!physical.has(key)) {
      try {
        physical.set(key, pathKey(realpathSync.native(file)));
      } catch {
        physical.set(key, key);
      }
    }
    return physical.get(key)!;
  };
  return identity;
}

function physicalSources(state: WorkerState, request: SourceRequest & { graphs: Map<string, Sources> }) {
  const { files } = request;
  const graphs: Map<string, Sources> = request.graphs;
  const { eligible, allEligible, selected } = propertySelection(request, true);
  const identity = physicalIdentity();
  const isExternal = externalLookup(state);
  const order = new Map([...graphs.keys()].map((project, index) => [project, index]));
  const candidates = [...allEligible].map(([key, project]) => {
    const graph = graphs.get(project)!;
    const source = graph.sources.get(key)!;
    return {
      key, source, project,
      selected: eligible.has(key) && (!files.size || selected.has(key)),
      inRoot: !isExternal(source),
    };
  });
  candidates.sort((a, b) => order.get(a.project)! - order.get(b.project)! ||
    (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const physical = new Map<string, (typeof candidates)[number]>();
  for (const candidate of candidates) {
    const key = identity(candidate.source);
    const previous = physical.get(key);
    if (!previous || (!previous.selected && candidate.selected)) physical.set(key, candidate);
  }
  return candidates.filter((candidate) => physical.get(identity(candidate.source)) === candidate);
}

function typeCoverage(state: WorkerState, req: WorkerRequest) {
  const request = sourceRequest(state, req, (host) => host.typeCoverage());
  const { graphs, failed, collect } = request;
  const selected = new Map<string, { key: string; source: string }[]>();
  for (const { project, key, source, selected: include } of physicalSources(state, request)) {
    if (!include) continue;
    const members = selected.get(project) ?? [];
    members.push({ key, source });
    selected.set(project, members);
  }
  const rows = [];
  for (const [project, graph] of graphs) {
    const sites = collect(project, () => {
      const facts = [];
      for (const { key, source } of selected.get(project) ?? []) {
        for (const site of graph.scan(key)) facts.push({ ...site, project, source });
      }
      return facts;
    });
    if (!sites) continue;
    sites.sort((a, b) => compareSites(a, b) || a.length - b.length || a.kind.localeCompare(b.kind));
    for (const [i, site] of sites.entries()) {
      const previous = sites[i - 1];
      if (previous && compareSites(previous, site) === 0 && previous.length === site.length && previous.kind === site.kind) continue;
      rows.push(site);
    }
  }
  for (const file of request.files.values()) checkOwners(request, file);
  assertSourceCoverage(request);
  const { hits, ...summary } = summarizeCoverage(rows);
  return {
    ...capList(inRootFirst(state, hits, (row) => row.source), request.cap),
    ...summary, projects: [...graphs.keys()], failed, incomplete: failed.length > 0,
  };
}

export type RawTypeCoverage = ReturnType<typeof typeCoverage>;

function findDuplicatedCode(state: WorkerState, req: WorkerRequest) {
  if (req.minTokens !== undefined && typeof req.minTokens !== 'number') {
    throw new InvalidArgumentError('minTokens must be an integer in [20, 500]');
  }
  const minTokens = intArg('minTokens', req.minTokens, 50, 20, 500);
  const ids = new Map<string, number>();
  const intern = (key: string) => {
    if (!ids.has(key)) ids.set(key, ids.size);
    return ids.get(key)!;
  };
  const request = sourceRequest(state, req, (host) => host.duplicateTokens(intern));
  const { graphs, failed } = request;
  const streams = physicalSources(state, request).map((candidate) => ({
    ...candidate, ...graphs.get(candidate.project)!.tokens.get(candidate.key)!,
  }));
  const result = duplicateCode(streams, minTokens, request.cap);
  const lines = new Map<number, LineIndex>();
  const items = result.items.map((group) => ({
    ...group,
    occurrences: group.occurrences.map(({ file, token }) => {
      const { project, source, text, spans } = streams[file]!;
      if (!lines.has(file)) lines.set(file, new LineIndex(text));
      const start = spans[token]!.start;
      const length = spans[token + group.tokenCount - 1]!.end - start;
      return { project, source, start, length, ...lines.get(file)!.positionAt(start) };
    }),
  }));
  return { ...result, items, projects: [...graphs.keys()], failed, incomplete: failed.length > 0 };
}

export type RawDuplicatedCode = ReturnType<typeof findDuplicatedCode>;

function findUnusedSymbols(state: WorkerState, req: WorkerRequest) {
  const request = sourceRequest(state, req, (host) => host.unusedSymbols());
  const { graphs, files, failed } = request;
  const roots: Root[] = [];
  const seeds: Binding[] = [];
  const declarations: Binding[] = [];
  const coverage: CoverageGap[] = [];
  const seen = new Set<string>();
  const seed = (root: Root) => {
    const id = JSON.stringify([root.project, pathKey(root.source), root.origin, root.manifest, root.field]);
    if (seen.has(id)) return;
    seen.add(id);
    roots.push(root);
    const entry = graphs.get(root.project)!.entries.get(pathKey(root.source))!;
    if (entry.executable) seeds.push(entry.execution);
    if (root.role === 'public') seeds.push(entry.surface);
  };
  const seedMatchingPrograms = (root: Omit<Root, 'project'>) => {
    for (const [project, graph] of graphs) {
      const member = graph.sources.get(pathKey(root.source));
      const aliases = member ? [member] : distinctAliases(graph.aliases(root.source));
      if (aliases.length > 1 && root.origin === 'package') {
        coverage.push({ project, manifest: root.manifest!, field: root.field!, reason: 'ambiguous-entry' });
        continue;
      }
      const source = uniqueAlias(root.source, aliases);
      if (source) seed({ ...root, project, source });
    }
  };
  if (req.entryPoints !== undefined && (!Array.isArray(req.entryPoints) || !req.entryPoints.length ||
      req.entryPoints.some((file) => typeof file !== 'string' || !file))) {
    throw new InvalidArgumentError('entryPoints must be a nonempty list of source paths');
  }
  for (const file of (req.entryPoints as string[] | undefined) ?? []) {
    checkOwners(request, file);
    const key = pathKey(file);
    const exact = [...graphs.values()].find((graph) => graph.sources.has(key));
    const source = exact?.sources.get(key) ?? uniqueAlias(file, distinctAliases(
      [...graphs.values()].flatMap((graph) => graph.aliases(file)),
    ));
    if (!source) throw request.missingOwner(file);
    seedMatchingPrograms({ source, role: 'public', origin: 'explicit' });
  }
  for (const root of packageRoots(parentDir(state.tsconfigPath), graphs, coverage)) seedMatchingPrograms(root);
  const { eligible, selected } = propertySelection(request, true);
  const resolutions = new Map<string, { project: string; source: string; target: string }>();
  const identity = physicalIdentity();
  for (const [project, graph] of graphs) {
    for (const gap of graph.coverage) coverage.push({ project, ...gap });
    for (const declaration of graph.declarations) declarations.push(declaration);
    for (const fact of graph.facts) {
      if (fact.resolution !== 'file') {
        coverage.push({ project, source: fact.source, start: fact.start, reason: fact.resolution });
        continue;
      }
      const site = JSON.stringify([identity(fact.source), fact.start, fact.length]);
      const previous = resolutions.get(site);
      if (previous && identity(previous.target) !== identity(fact.target)) {
        coverage.push({ project, source: fact.source, start: fact.start, reason: 'inconsistent-resolution' });
        coverage.push({ project: previous.project, source: previous.source, start: fact.start, reason: 'inconsistent-resolution' });
      } else if (!previous) {
        resolutions.set(site, { project, source: fact.source, target: fact.target });
      }
    }
  }
  if (!roots.length) coverage.push({ reason: 'no-roots' });
  const incompleteSet = new Set(coverage.flatMap((gap) => gap.project ? [gap.project] : []));
  const incompleteProjects = [...graphs.keys()].filter((project) => incompleteSet.has(project));
  const incomplete = !!(coverage.length || failed.length);
  const used = reachable(seeds, declarations);
  const rows = [];
  for (const [project, graph] of graphs) {
    const candidates = graph.locals.map((row) => ({ ...row, evidence: 'local' as const }));
    const facts = [...candidates, ...[...graph.exports].flatMap((binding) =>
      binding.site && !used.has(binding) ? [{ ...binding.site, evidence: 'export' as const, incomplete }] : [])];
    facts.sort(compareSites);
    for (const row of facts) {
      const key = pathKey(row.source);
      if (eligible.get(key) === project && (!files.size || selected.has(key))) rows.push({ project, ...row });
    }
  }
  return {
    ...capList(inRootFirst(state, rows, (row) => row.source), request.cap),
    projects: [...graphs.keys()], failed, incomplete, incompleteProjects, roots, coverage,
  };
}

export type RawUnusedSymbols = ReturnType<typeof findUnusedSymbols>;

function getComplexityMetrics(state: WorkerState, req: WorkerRequest) {
  return propertyRows(state, req, (host) => host.complexityMetrics(), false);
}

function getCohesionMetrics(state: WorkerState, req: WorkerRequest) {
  return propertyRows(state, req, (host) => host.cohesionMetrics(), false);
}

function findUnusedImports(state: WorkerState, req: WorkerRequest) {
  return propertyRows(state, req, (host) => host.unusedImports(), true);
}

export type RawUnusedImports = ReturnType<typeof findUnusedImports>;
export type RawCohesionMetrics = ReturnType<typeof getCohesionMetrics>;
export type RawComplexityMetrics = ReturnType<typeof getComplexityMetrics>;
export type RawCouplingMetrics = ReturnType<typeof getCouplingMetrics>;
export type RawLayerViolations = ReturnType<typeof checkLayerViolations>;
export type RawProjectGraph = ReturnType<typeof projectGraph>;
export type RawModuleDependencies = ReturnType<typeof moduleDependencies>;
export type RawCircularImports = ReturnType<typeof findCircularImports>;

export const STRUCTURE_HANDLERS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  ['projectGraph', projectGraph],
  ['moduleDependencies', moduleDependencies],
  ['checkLayerViolations', checkLayerViolations],
  ['getCohesionMetrics', getCohesionMetrics],
  ['getComplexityMetrics', getComplexityMetrics],
  ['getCouplingMetrics', getCouplingMetrics],
  ['findCircularImports', findCircularImports],
  ['findDuplicatedCode', findDuplicatedCode],
  ['testReferenceMap', (state, req) => testReferences(state, req, 'test')],
  ['testRelatedFiles', (state, req) => testReferences(state, req, 'production')],
  ['typeCoverage', typeCoverage],
  ['findUnusedImports', findUnusedImports],
  ['findUnusedSymbols', findUnusedSymbols],
  [
    'syntaxTree',
    (state, req) => {
      const ts = state.ts;
      let file = normalizePath(String(req.file));
      const owner = readerOf(state, file);
      file = owner.sourceFile(file).fileName;
      const text = sourceOf(owner, file);
      const index = new LineIndex(text);
      const depth = intArg('depth', req.depth, DEFAULT_DEPTH, 0, MAX_DEPTH);
      const cap = intArg('cap', req.cap, DEFAULT_NODE_CAP, 1, MAX_NODE_CAP);

      let regionStart = 0;
      let regionEnd = text.length;
      if (req.line !== undefined) {
        const first = Number(req.line);
        const last = req.endLine === undefined ? first : Number(req.endLine);
        // A non-integer is a malformed argument; only a well-formed line outside the file is LineOutOfRange.
        if (!Number.isInteger(first)) throw new InvalidArgumentError(`line must be an integer; got ${String(req.line)}`);
        if (!Number.isInteger(last)) throw new InvalidArgumentError(`endLine must be an integer; got ${String(req.endLine)}`);
        for (const l of [first, last]) if (l < 1 || l > index.lineCount) throw new LineOutOfRangeError(l, index.lineCount);
        if (last < first) throw new InvalidArgumentError('endLine must not be before line');
        regionStart = index.lineStart(first);
        regionEnd = index.lineEnd(last);
      } else if (req.endLine !== undefined) {
        throw new InvalidArgumentError('endLine requires line');
      }

      const sf = owner.getProgram().getSourceFile(file)!;
      const name = namerFor(ts);
      let count = 0;
      let truncated = false;

      // A node is in the region when its span, including its leading JSDoc, meets it: a region on a
      // declaration's JSDoc line resolves to that declaration (whose `line` is still its first code
      // line). Other comments and blank lines are trivia: only nodes that genuinely span them qualify.
      const inRegion = (n: TsNode): boolean => !(n.end <= regionStart || n.getStart(sf, true) >= regionEnd);

      // The root reports its full span (line 1, leading comments included); every other node reports
      // its first code line. `endLine` is the node's last code line either way.
      const make = (n: TsNode, root: boolean): TreeNode => {
        count++;
        const start = n.getStart(sf);
        const out: TreeNode = {
          kind: name(n.kind),
          line: index.positionAt(root ? n.getFullStart() : start).line,
          endLine: index.positionAt(Math.max(start, n.end - 1)).line,
        };
        if (ts.isIdentifier(n) || ts.isPrivateIdentifier(n)) out.text = n.text;
        return out;
      };

      // Breadth-first: the node budget is spent level by level, so every in-region top-level statement
      // is shown before any grandchild and a large first statement cannot starve the later ones. Any
      // in-region child left out (depth limit or node cap) is counted as `more` on the node that owns it.
      // The root is always answered (even for a region with no statements), so `nodes` is never 0.
      const tree = make(sf, true);
      const queue: { n: TsNode; out: TreeNode; d: number }[] = [{ n: sf, out: tree, d: 0 }];
      for (let i = 0; i < queue.length; i++) {
        const { n, out, d } = queue[i]!;
        const kids: TreeNode[] = [];
        let more = 0;
        // braced bodies: forEachChild stops the moment its callback returns a truthy value
        ts.forEachChild(n, (c) => {
          if (!inRegion(c)) return;
          if (d >= depth) {
            more++;
          } else if (count >= cap) {
            more++;
            truncated = true;
          } else {
            const child = make(c, false);
            kids.push(child);
            queue.push({ n: c, out: child, d: d + 1 });
          }
        });
        if (kids.length > 0) out.children = kids;
        if (more > 0) out.more = more;
      }
      return { tree, nodes: count, ...(truncated ? { truncated: true as const } : {}) };
    },
  ],
]);

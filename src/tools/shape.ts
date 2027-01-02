import { isAbsolute, relative, resolve } from 'node:path';
import type {
  RawDuplicatedCode, RawCircularImports, RawCohesionMetrics, RawComplexityMetrics, RawCouplingMetrics, RawLayerViolations,
  RawModuleDependencies, RawProjectGraph, RawUnusedImports, RawUnusedSymbols, RawTypeCoverage, RawTestReferences,
} from '../worker/handlers/structure.js';
import type { DiagnosticReport, Summary } from '../core/diagnostics-summary.js';
import type { ChainLink } from '../core/enclosing.js';
import type { ApplyWarning } from '../core/types.js';
import { PathEscapeError, assertWithinRoot, belowRoot, normalizePath, pathKey, rootSpellings } from '../core/paths.js';
import {
  groupUsage,
  type Capped,
  type FailedProject,
  type RawHit,
  type Relativizer,
  type SuperRef,
  type SymbolItem,
  type UsageEnvelope,
} from '../core/results.js';

// Host-side shaping: turns the worker's raw answers into the agent-facing envelope. The worker
// holds the source text and returns absolute paths; only here is the workspace root known.

function containedPaths(rootDir: string, display: (root: string, file: string, real: string) => string): Relativizer {
  const root = normalizePath(rootDir);
  return (file) => {
    const f = normalizePath(file);
    let real: string;
    try {
      real = assertWithinRoot(f, root);
    } catch (e) {
      // Reads are ANSWERED for files outside the root (a sibling-include is legitimate) but flagged.
      if (e instanceof PathEscapeError) return { path: f, external: true };
      throw e;
    }
    return { path: display(root, f, real), external: false };
  };
}

export function relativizer(rootDir: string): Relativizer {
  let spellings: string[] | undefined;
  return containedPaths(rootDir, (root, f, real) => {
    // The compiler may spell it through the link or its target (either may be the root's),
    // or through another alias altogether: then only the realpath is under a known spelling.
    spellings ??= rootSpellings(root);
    return belowRoot(f, spellings) ?? belowRoot(real, spellings) ?? '';
  });
}

function graphPaths(rootDir: string) {
  // Preserve compiler identity across junctions. A relative address must round-trip
  // through Runtime.query, including when it starts with '..' but is physically inside.
  const address = containedPaths(rootDir, (root, file) => {
    const rel = normalizePath(relative(root, file));
    return !isAbsolute(rel) && pathKey(normalizePath(resolve(root, rel))) === pathKey(file) ? rel : file;
  });
  const external = new Set<string>();
  const path = (file: string) => {
    const result = address(file);
    if (result.external) external.add(result.path);
    return result.path;
  };
  const envelope = (raw: Omit<RawComplexityMetrics, 'items'>) => ({
    projects: raw.projects.map(path),
    total: raw.total,
    omitted: raw.omitted,
    truncated: raw.truncated,
    incomplete: raw.incomplete,
    ...(raw.failed.length ? { failed: raw.failed.map((failure) => ({ ...failure, project: path(failure.project) })) } : {}),
    ...(external.size ? { external: [...external] } : {}),
  });
  return { path, envelope };
}

export function duplicatedCodeResult(raw: RawDuplicatedCode, rootDir: string) {
  const { path, envelope } = graphPaths(rootDir);
  const results = raw.items.map((group) => ({
    ...group,
    occurrences: group.occurrences.map((row) => ({ ...row, project: path(row.project), source: path(row.source) })),
  }));
  return { results, ...envelope(raw) };
}

export function unusedSymbolsResult(raw: RawUnusedSymbols, rootDir: string) {
  const { path, envelope } = graphPaths(rootDir);
  const results = raw.items.map((row) => ({ ...row, project: path(row.project), source: path(row.source) }));
  const roots = raw.roots.map((root) => ({
    ...root, project: path(root.project), source: path(root.source),
    ...(root.manifest ? { manifest: path(root.manifest) } : {}),
  }));
  const coverage = raw.coverage.map((gap) => ({
    ...gap, ...(gap.project ? { project: path(gap.project) } : {}),
    ...(gap.source ? { source: path(gap.source) } : {}),
    ...(gap.manifest ? { manifest: path(gap.manifest) } : {}),
    ...(gap.target ? { target: path(gap.target) } : {}),
  }));
  return { results, roots, coverage, incompleteProjects: raw.incompleteProjects.map(path), ...envelope(raw) };
}

export function projectGraphResult(raw: RawProjectGraph, rootDir: string) {
  const { path, envelope } = graphPaths(rootDir);
  const results = raw.items.map((row) => ({
    ...row, project: path(row.project), references: row.references?.map(path) ?? null,
  }));
  return { results, ...envelope(raw) };
}

export function testReferencesResult(raw: RawTestReferences, rootDir: string, endpoint: 'test' | 'production') {
  const { path, envelope } = graphPaths(rootDir);
  const results: Record<string, object[]> = Object.create(null);
  for (const { test, production, project, ...hit } of raw.items) {
    const key = path(endpoint === 'test' ? test : production);
    const counterpart = endpoint === 'test' ? { production: path(production) } : { test: path(test) };
    (results[key] ??= []).push({ ...counterpart, project: path(project), ...hit });
  }
  const incompleteProjects = raw.incompleteProjects.map(path);
  return { results, incompleteProjects, ...envelope(raw) };
}

export function moduleDependenciesResult(raw: RawModuleDependencies, rootDir: string) {
  const { path, envelope } = graphPaths(rootDir);
  type Group = Record<string, object[]>;
  const results: Group = Object.create(null);
  const unresolved: Group = Object.create(null);
  const nonliteral: Group = Object.create(null);
  for (const { source, ...fact } of raw.items) {
    const group = fact.resolution === 'unresolved' ? unresolved : fact.resolution === 'nonliteral' ? nonliteral : results;
    (group[path(source)] ??= []).push({
      ...fact,
      project: path(fact.project),
      ...(fact.resolution === 'file' ? { target: path(fact.target) } : {}),
      ...(fact.resolution === 'ambient'
        ? { declarations: fact.declarations.map((decl) => ({ ...decl, file: path(decl.file) })) }
        : {}),
    });
  }
  const incompleteProjects = raw.incompleteProjects.map(path);
  return { results, unresolved, nonliteral, incompleteProjects, ...envelope(raw) };
}

export function circularImportsResult(raw: RawCircularImports, rootDir: string) {
  const { path, envelope } = graphPaths(rootDir);
  const results = raw.items.map(({ project, files, incomplete }) => ({
    project: path(project), files: files.map(path), incomplete,
  }));
  const incompleteProjects = raw.incompleteProjects.map(path);
  return { results, incompleteProjects, ...envelope(raw) };
}

export function couplingMetricsResult(raw: RawCouplingMetrics, rootDir: string) {
  const { path, envelope } = graphPaths(rootDir);
  const results = raw.items.map((row) => ({
    ...row, project: path(row.project), source: path(row.source), externalDependencies: row.externalDependencies.map(path),
  }));
  const incompleteProjects = raw.incompleteProjects.map(path);
  return { results, incompleteProjects, ...envelope(raw) };
}

function propertyMetricsResult<T extends { project: string; source: string }>(
  raw: Omit<RawComplexityMetrics, 'items'> & { items: T[] }, rootDir: string,
) {
  const { path, envelope } = graphPaths(rootDir);
  const results = raw.items.map((row) => ({ ...row, project: path(row.project), source: path(row.source) }));
  return { results, ...envelope(raw) };
}

export function typeCoverageResult(raw: RawTypeCoverage, rootDir: string) {
  const { coverage, explicitAny, inferredAny } = raw;
  return { ...propertyMetricsResult(raw, rootDir), coverage, explicitAny, inferredAny };
}

export function unusedImportsResult(raw: RawUnusedImports, rootDir: string) {
  return propertyMetricsResult(raw, rootDir);
}

export function complexityMetricsResult(raw: RawComplexityMetrics, rootDir: string) {
  return propertyMetricsResult(raw, rootDir);
}

export function cohesionMetricsResult(raw: RawCohesionMetrics, rootDir: string) {
  return propertyMetricsResult(raw, rootDir);
}

export function layerViolationsResult(raw: RawLayerViolations, rootDir: string) {
  const { path, envelope } = graphPaths(rootDir);
  const results = raw.items.map((row) => ({
    ...row, project: path(row.project), source: path(row.source), target: path(row.target),
  }));
  const incompleteProjects = raw.incompleteProjects.map(path);
  return { results, unmatchedLayerPatterns: raw.unmatchedLayerPatterns, incompleteProjects, ...envelope(raw) };
}

export type At = { line: number; character: number };

type BackendDegradation = { degraded?: string[] };

function degradationFields({ degraded }: BackendDegradation): BackendDegradation {
  return degraded === undefined ? {} : { degraded };
}

export type RawUsage = Capped<RawHit> & BackendDegradation & {
  at?: At;
  occurrences?: number;
  projects?: string[];
  project?: string;
  failed?: FailedProject[];
};

export type UsageResult = UsageEnvelope & BackendDegradation & { at?: At; occurrences?: number; queriedFileExternal?: true };

export function usageResult(raw: RawUsage, rootDir: string, queriedFile?: string): UsageResult {
  const rel = relativizer(rootDir);
  const projects = (raw.projects ?? (raw.project ? [raw.project] : undefined))?.map((p) => rel(p).path);
  const failed = raw.failed?.map((f) => ({ ...f, project: rel(f.project).path }));
  return {
    ...groupUsage(raw, { rel, projects, failed }),
    ...degradationFields(raw),
    ...(raw.at ? { at: raw.at } : {}),
    ...(raw.occurrences ? { occurrences: raw.occurrences } : {}),
    ...(queriedFile !== undefined && rel(queriedFile).external ? { queriedFileExternal: true as const } : {}),
  };
}

export type RawSymbol = { name: string; kind: string; start: number; line: number; text: string; occ?: number };
export type RawSymbols = BackendDegradation & {
  symbols: RawSymbol[];
  importsOmitted: number;
  total: number;
  omitted: number;
  truncated: boolean;
};

export function symbolsResult(raw: RawSymbols, rootDir: string, queriedFile?: string) {
  return {
    symbols: raw.symbols.map((s) => ({
      name: s.name,
      kind: s.kind,
      line: s.line,
      text: s.text,
      ...(s.occ !== undefined && s.occ > 1 ? { occ: s.occ } : {}),
    })),
    importsOmitted: raw.importsOmitted,
    total: raw.total,
    omitted: raw.omitted,
    truncated: raw.truncated,
    ...degradationFields(raw),
    ...(queriedFile !== undefined && relativizer(rootDir)(queriedFile).external ? { queriedFileExternal: true as const } : {}),
  };
}

export type RawEnclosingSymbol = BackendDegradation & { at: At; chain: ChainLink[] };

export function enclosingSymbolResult(raw: RawEnclosingSymbol, rootDir: string, queriedFile?: string) {
  return {
    chain: raw.chain,
    at: raw.at,
    ...degradationFields(raw),
    ...(queriedFile !== undefined && relativizer(rootDir)(queriedFile).external ? { queriedFileExternal: true as const } : {}),
  };
}

export type RawSymbolInfo = {
  at: At;
  occurrences?: number;
  name: string;
  kind: string;
  type: string;
  signatures: string[];
  doc: string;
  declaredAt?: RawHit;
  project: string;
};

export function symbolInfoResult(raw: RawSymbolInfo, rootDir: string, queriedFile?: string) {
  const rel = relativizer(rootDir);
  const declared = raw.declaredAt
    ? (() => {
        const r = rel(raw.declaredAt.file);
        return {
          file: r.path,
          line: raw.declaredAt.line,
          text: raw.declaredAt.text,
          ...(raw.declaredAt.occ !== undefined && raw.declaredAt.occ > 1 ? { occ: raw.declaredAt.occ } : {}),
          ...(r.external ? { external: true as const } : {}),
        };
      })()
    : undefined;
  return {
    name: raw.name,
    kind: raw.kind,
    ...(raw.type ? { type: raw.type } : {}),
    ...(raw.signatures.length > 0 ? { signatures: raw.signatures } : {}),
    ...(raw.doc ? { doc: raw.doc } : {}),
    ...(declared ? { declaredAt: declared } : {}),
    at: raw.at,
    ...(raw.occurrences ? { occurrences: raw.occurrences } : {}),
    ...(queriedFile !== undefined && rel(queriedFile).external ? { queriedFileExternal: true as const } : {}),
  };
}

export type RawCalls = BackendDegradation & {
  at: At;
  occurrences?: number;
  callers?: Capped<RawHit>;
  callees?: Capped<RawHit>;
  projects: string[];
  failed?: FailedProject[];
};

export function callsResult(raw: RawCalls, rootDir: string, queriedFile?: string) {
  const rel = relativizer(rootDir);
  const side = (s: Capped<RawHit>) => groupUsage(s, { rel });
  return {
    ...(raw.callers ? { callers: side(raw.callers) } : {}),
    ...(raw.callees ? { callees: side(raw.callees) } : {}),
    at: raw.at,
    ...(raw.occurrences ? { occurrences: raw.occurrences } : {}),
    projects: raw.projects.map((p) => rel(p).path),
    ...degradationFields(raw),
    ...(raw.failed && raw.failed.length > 0 ? { failed: raw.failed.map((f) => ({ ...f, project: rel(f.project).path })) } : {}),
    ...(queriedFile !== undefined && rel(queriedFile).external ? { queriedFileExternal: true as const } : {}),
  };
}

export type RawHierarchy = {
  at: At;
  occurrences?: number;
  supers: SuperRef[];
  subs: Capped<RawHit>;
  projects: string[];
  failed?: FailedProject[];
};

export function typeHierarchyResult(raw: RawHierarchy, rootDir: string, queriedFile?: string) {
  const rel = relativizer(rootDir);
  const ref = (h: RawHit) => {
    const r = rel(h.file);
    return {
      name: h.text,
      kind: h.kind ?? '',
      file: r.path,
      line: h.line,
      ...(h.occ !== undefined && h.occ > 1 ? { occ: h.occ } : {}),
      ...(r.external ? { external: true as const } : {}),
    };
  };
  return {
    supers: raw.supers.map((s) => ({ ...ref(s), rel: s.rel, depth: s.depth })),
    subs: raw.subs.items.map(ref),
    subsTotal: raw.subs.total,
    subsOmitted: raw.subs.omitted,
    truncated: raw.subs.truncated,
    at: raw.at,
    ...(raw.occurrences ? { occurrences: raw.occurrences } : {}),
    projects: raw.projects.map((p) => rel(p).path),
    ...(raw.failed && raw.failed.length > 0 ? { failed: raw.failed.map((f) => ({ ...f, project: rel(f.project).path })) } : {}),
    ...(queriedFile !== undefined && rel(queriedFile).external ? { queriedFileExternal: true as const } : {}),
  };
}

export type RawSymbolSearch = BackendDegradation & {
  items: SymbolItem[];
  total: number;
  omitted: number;
  truncated: boolean;
  fetchLimited?: true;
  failed?: FailedProject[];
};

export function symbolSearchResult(raw: RawSymbolSearch, rootDir: string) {
  const rel = relativizer(rootDir);
  return {
    results: raw.items.map((i) => {
      const r = rel(i.file);
      return {
        name: i.name,
        kind: i.kind,
        ...(i.container ? { container: i.container } : {}),
        file: r.path,
        line: i.line,
        ...(i.occ !== undefined && i.occ > 1 ? { occ: i.occ } : {}),
        ...(r.external ? { external: true as const } : {}),
      };
    }),
    total: raw.total,
    omitted: raw.omitted,
    truncated: raw.truncated,
    ...degradationFields(raw),
    // A project filled the compiler fetch limit: `total` is a lower bound, narrow the query.
    ...(raw.fetchLimited ? { fetchLimited: true as const } : {}),
    ...(raw.failed && raw.failed.length > 0 ? { failed: raw.failed.map((f) => ({ ...f, project: rel(f.project).path })) } : {}),
  };
}

export type RawDiagnostics = {
  items: DiagnosticReport[];
  total: number;
  omitted: number;
  truncated: boolean;
  summary: Summary;
  unchecked?: string[];
  failed?: FailedProject[];
};

export function diagnosticsResult(raw: RawDiagnostics, rootDir: string) {
  const rel = relativizer(rootDir);
  const results = Object.create(null) as Record<
    string,
    { line: number; character: number; code: number; severity: string; message: string }[]
  >;
  const external: string[] = [];
  for (const d of raw.items) {
    const r = rel(d.file);
    (results[r.path] ??= []).push({ line: d.line, character: d.character, code: d.code, severity: d.severity, message: d.message });
    if (r.external && !external.includes(r.path)) external.push(r.path);
  }
  const uncheckedExternal = new Set<string>();
  const unchecked = raw.unchecked?.map((file) => {
    const r = rel(file);
    if (r.external) uncheckedExternal.add(r.path);
    return r.path;
  });
  return {
    results,
    total: raw.total,
    omitted: raw.omitted,
    truncated: raw.truncated,
    summary: raw.summary,
    ...(unchecked?.length ? { unchecked } : {}),
    ...(uncheckedExternal.size ? { uncheckedExternal: [...uncheckedExternal] } : {}),
    ...(raw.failed && raw.failed.length > 0 ? { failed: raw.failed.map((f) => ({ ...f, project: rel(f.project).path })) } : {}),
    ...(external.length > 0 ? { external } : {}),
  };
}

// The raw result of every writer tool (host/apply.ts ApplyResult / VerifyResult), declared
// structurally so the tool layer's shaping does not import the host.
type RawWriterDiagnostic = { file: string; code: number; message: string; line?: number; character?: number };
export type RawWriterResult = {
  sequence: number;
  files: string[];
  warnings: ApplyWarning[];
  diagnosticsDelta?: { added: RawWriterDiagnostic[]; removed: RawWriterDiagnostic[] } | null;
  reverted?: boolean;
  addedDiagnostics?: RawWriterDiagnostic[];
};

/**
 * Writer results in the read-tool shape: `files` workspace-relative with out-of-root files listed
 * in `external` (as diagnosticsResult does), and every delta diagnostic as the agent-facing
 * `{file, line, character, code, message}` that chains into diagnostic_details. The raw `start`
 * offset is dropped. A null delta (could not be computed) and an absent one (reverts) pass through.
 */
export function writerResult(raw: RawWriterResult, rootDir: string) {
  const rel = relativizer(rootDir);
  const external: string[] = [];
  const path = (file: string): string => {
    const r = rel(file);
    if (r.external && !external.includes(r.path)) external.push(r.path);
    return r.path;
  };
  const diag = (d: RawWriterDiagnostic) => ({
    file: path(d.file),
    line: d.line,
    character: d.character,
    code: d.code,
    message: d.message,
  });
  const delta = raw.diagnosticsDelta;
  return {
    sequence: raw.sequence,
    files: raw.files.map(path),
    warnings: raw.warnings.map((warning) => typeof warning === 'string'
      ? warning
      : `diagnosticsDelta excludes files that could not be checked (no healthy project owns them): ${warning.files.map(path).join(', ')}`),
    ...(raw.reverted !== undefined ? { reverted: raw.reverted } : {}),
    ...(delta === undefined ? {} : { diagnosticsDelta: delta === null ? null : { added: delta.added.map(diag), removed: delta.removed.map(diag) } }),
    ...(raw.addedDiagnostics ? { addedDiagnostics: raw.addedDiagnostics.map(diag) } : {}),
    ...(external.length > 0 ? { external } : {}),
  };
}

export type RawWorkspaceDiagnostics = {
  summary: Summary;
  topFiles: { file: string; count: number }[];
  filesChecked: number;
  filesWithDiagnostics: number;
  projects: number;
  unchecked?: number;
  failed?: FailedProject[];
};

function diagnosticFile(rel: Relativizer, file: string) {
  const r = rel(file);
  return { file: r.path, ...(r.external ? { external: true as const } : {}) };
}

export function workspaceDiagnosticsResult(raw: RawWorkspaceDiagnostics, rootDir: string) {
  const rel = relativizer(rootDir);
  return {
    summary: raw.summary,
    topFiles: raw.topFiles.map((f) => ({ ...diagnosticFile(rel, f.file), count: f.count })),
    filesChecked: raw.filesChecked,
    filesWithDiagnostics: raw.filesWithDiagnostics,
    projects: raw.projects,
    ...(raw.unchecked ? { unchecked: raw.unchecked } : {}),
    ...(raw.failed && raw.failed.length > 0 ? { failed: raw.failed.map((f) => ({ ...f, project: rel(f.project).path })) } : {}),
  };
}

export type RawDiagnosticDetails = BackendDegradation & {
  file: string;
  diagnostic: { line: number; character: number; code: number; severity: string; message: string };
  fixes: { fixName?: string; actionId?: string; fixId?: string; description: string; unsupportedReason?: string }[];
  related?: { file?: string; line?: number; message: string }[];
  relatedOmitted?: number;
  matches?: number;
};

export function diagnosticDetailsResult(raw: RawDiagnosticDetails, rootDir: string) {
  const rel = relativizer(rootDir);
  const queried = rel(raw.file);
  return {
    file: queried.path,
    ...(queried.external ? { queriedFileExternal: true as const } : {}),
    diagnostic: raw.diagnostic,
    fixes: raw.fixes,
    ...degradationFields(raw),
    ...(raw.related ? { related: raw.related.map((r) => ({ ...r, ...(r.file ? diagnosticFile(rel, r.file) : {}) })) } : {}),
    ...(raw.relatedOmitted ? { relatedOmitted: raw.relatedOmitted } : {}),
    ...(raw.matches ? { matches: raw.matches } : {}),
  };
}

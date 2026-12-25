import fs from 'node:fs';
import { dirname } from 'node:path';
import { ScriptVersions, createHostConfig } from './snapshot-host.js';
import { readConfigTracked, resolveReferencePath, type ConfigInputs } from './config-inputs.js';
import { EmptyGraphError, resolveGraph, type ConfigNode } from '../core/tsconfig-graph.js';
import { normalizePath, pathKey } from '../core/paths.js';
import { sourcePositions } from './source-positions.js';
import { InvalidTsconfigError, SourceUnreadableError } from '../core/request-errors.js';
import type { TsLanguageService, TsModule, TsProgram, TsSourceFile } from './ts-types.js';

// Request-scoped program sync. Without `getProjectVersion`, EVERY LanguageService call (and every
// getProgram) runs TypeScript's full host-data sync: one getScriptVersion — a statSync — per
// program file. Loops that make one LS call per file or per hit therefore paid O(files × program)
// stats per request. Inside a worker request (beginRequest..endRequest) the host reports a project
// version instead, so TypeScript syncs once per request per project and memoizes the program for
// the rest of that request: one disk snapshot per request (peer writes landing mid-request are
// seen by the next request). The epoch only ever increases, so it can never equal a stale
// `lastProjectVersion` TypeScript remembers from an earlier request. Every request bumps it, so an
// `invalidate` (its own request) forces the next LS call anywhere — including one resuming after a
// yield — to resync. Outside any request the host reports no version and keeps the full per-call
// sync, so direct ProjectHost users (tests writing disk between calls) never see a memoized program.
let epoch = 0;
let inFlight = 0;

/** Open a request scope: programs sync at most once per project until the scope's next change. */
export function beginRequest(): void {
  epoch++;
  inFlight++;
}

/** Close a scope opened by beginRequest (call from a `finally`). */
export function endRequest(): void {
  inFlight--;
}

/**
 * Requests currently open (begun, not yet ended), including ones paused at an `await`. Eviction
 * runs only when this is 0: a paused request may hold a LanguageService it will resume using.
 */
export function requestsInFlight(): number {
  return inFlight;
}

// Monotonic use stamp shared by every ProjectHost in the process: comparing two projects' stamps
// orders them by last use (LRU eviction, worker/context.ts enforceCap). A counter, not a clock, so
// two uses in the same millisecond still order.
let useClock = 0;

export class ProjectHost {
  #ls: TsLanguageService | undefined;
  #lastUsed = 0;
  #node: ConfigNode;
  #inputs: ConfigInputs | undefined;
  // Bumped whenever `node` is swapped, so a refresh mid-request (e.g. ownerOf's retry for a newly
  // created file) changes the project version and the next LS call sees the new fileNames/options.
  #gen = 0;
  readonly versions = new ScriptVersions();

  constructor(
    private readonly ts: TsModule,
    node: ConfigNode,
    inputs?: ConfigInputs,
  ) {
    this.#node = node;
    this.#inputs = inputs;
  }

  /** The CURRENT config-derived node (swapped by refresh); never cache its fileNames. */
  get node(): ConfigNode {
    return this.#node;
  }

  /** What `node` was read from; undefined when unknown (then every refresh re-reads). */
  get inputs(): ConfigInputs | undefined {
    return this.#inputs;
  }

  /**
   * Swap in a freshly read config (same tsconfig path): the LanguageService host reads
   * `node` on every call, so the new fileNames/options are seen on its next program sync.
   */
  refresh(next: ConfigNode, inputs?: ConfigInputs): void {
    this.#node = next;
    this.#inputs = inputs;
    this.#gen++;
  }

  // Materialize the LanguageService ONLY. Program/TypeChecker come from
  // getProgram(): a separate createProgram would double type-check cost and go
  // stale the moment the LanguageService rebuilt.
  materialize(): void {
    if (this.#ls) return;
    const ts = this.ts;
    const host = {
      ...createHostConfig(() => this.#node.fileNames, dirname(this.#node.path), this.versions),
      // Truthy and unchanged => TypeScript skips the host sync; undefined => full sync (see epoch).
      getProjectVersion: () => (inFlight > 0 ? `${epoch}:${this.#gen}` : undefined),
      getCompilationSettings: () => this.#node.options ?? {},
      // ts.sys.readFile strips a leading BOM: the ONE text source shared with FileWriter.read
      // (amendment A1), so spans computed here are valid offsets into what apply splices.
      getScriptSnapshot: (f: string) => {
        const text = ts.sys.readFile(f);
        return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
      },
      getDefaultLibFileName: (o: unknown) => ts.getDefaultLibFilePath(o),
      fileExists: ts.sys.fileExists,
      readFile: ts.sys.readFile,
      readDirectory: ts.sys.readDirectory,
      directoryExists: ts.sys.directoryExists,
      getDirectories: ts.sys.getDirectories,
    };
    this.#ls = ts.createLanguageService(host, ts.createDocumentRegistry());
  }

  getLanguageService(): TsLanguageService {
    this.materialize();
    this.#lastUsed = ++useClock;
    return this.#ls!;
  }

  /** True while a LanguageService is held (materialized and not since evicted). */
  get materialized(): boolean {
    return this.#ls !== undefined;
  }

  /** The use stamp of the last getLanguageService/getProgram call; 0 = never used. Larger = more recent. */
  get lastUsed(): number {
    return this.#lastUsed;
  }

  /**
   * Release the LanguageService (and the Program it holds); the next getLanguageService
   * re-materializes from disk. `versions` is KEPT: an `invalidate` bump recorded before eviction
   * must still distinguish a same-size, same-tick write after re-materialization. Returns whether
   * anything was released.
   */
  evict(): boolean {
    if (this.#ls === undefined) return false;
    const ls = this.#ls;
    this.#ls = undefined;
    ls.dispose();
    return true;
  }

  sourceFile(file: string): TsSourceFile {
    const source = programSource(this.getProgram(), file);
    if (source === undefined) {
      throw new SourceUnreadableError(`cannot read ${file}: project ${this.node.path} lists it but no source text is available`);
    }
    return source;
  }

  sourcePositions(file: string): ReturnType<typeof sourcePositions> {
    return sourcePositions(this.ts, this.sourceFile(file));
  }

  getProgram(): TsProgram {
    return this.getLanguageService().getProgram()!;
  }
}

/** Read a tsconfig into its node only (see readConfigTracked for the parse contract). */
export function readConfigWith(ts: TsModule) {
  const read = readConfigTracked(ts);
  return (p: string): ConfigNode => read(p).node;
}

/**
 * A config that does not parse, as far as its text can still be read. TypeScript's tsconfig reader
 * recovers what it can from a syntax error, so `references` is what the file still names (resolved
 * exactly as readConfigTracked resolves it); undefined when no `references` array survives (the file
 * is missing, or too broken to name any). `detail` is then the compiler's text plus the stated
 * reason that whatever the config references is not loaded, so those projects are never dropped
 * silently.
 */
export function describeBrokenConfig(ts: TsModule, e: InvalidTsconfigError): { references?: string[]; detail: string } {
  const refs: unknown = ts.readConfigFile(e.configPath, ts.sys.readFile).config?.references;
  if (!Array.isArray(refs)) {
    return { detail: `${e.detail} (any projects it references are not loaded until it parses)` };
  }
  const paths = refs.map((r) => (r as { path?: unknown } | null)?.path).filter((p): p is string => typeof p === 'string');
  return { references: paths.map((p) => resolveReferencePath(ts, e.configPath, p)), detail: e.detail };
}

/**
 * Build the workspace's projects from disk. A NON-root tsconfig that cannot be read or parsed (a
 * syntax error, a stale `references` entry naming a missing file) is reported through `onBroken`
 * and skipped, so the rest of the graph still answers (spec: partial results). The `references`
 * its text still names are walked (describeBrokenConfig), so the projects below a broken
 * intermediate config still load; when none can be read, the reported detail says they are not
 * loaded. Without `onBroken` every failure throws. The ROOT failing still throws, and so does a
 * graph left with no file-bearing project because its projects are broken (their error, not "zero
 * projects").
 *
 * `lastGood` (a rebuild of a live table, see worker/context.ts refreshProjects) supplies the node a
 * broken NON-root config had before it broke: the config is still reported through `onBroken`, but
 * the project keeps that node, so it stays hosted (its files answer InvalidTsconfig, not NoOwner)
 * and its last-good `references` are still walked. Without it (or with no last-good node for the
 * path) a broken config gets a file-less node and has no host.
 */
export function buildProjects(
  ts: TsModule,
  rootTsconfig: string,
  onBroken?: (configPath: string, detail: string) => void,
  lastGood?: (configPath: string) => { node: ConfigNode; inputs?: ConfigInputs } | undefined,
): ProjectHost[] {
  const root = normalizePath(rootTsconfig);
  const read = readConfigTracked(ts);
  const inputs = new Map<string, ConfigInputs>();
  const broken: InvalidTsconfigError[] = [];
  const tolerant = (p: string): ConfigNode => {
    try {
      const r = read(p);
      inputs.set(pathKey(r.node.path), r.inputs);
      return r.node;
    } catch (e) {
      if (!onBroken || !(e instanceof InvalidTsconfigError) || pathKey(p) === pathKey(root)) throw e;
      const kept = lastGood?.(p);
      if (kept) {
        broken.push(e);
        if (kept.inputs) inputs.set(pathKey(kept.node.path), kept.inputs);
        return kept.node;
      }
      const { references = [], detail } = describeBrokenConfig(ts, e);
      broken.push(detail === e.detail ? e : new InvalidTsconfigError(e.configPath, detail));
      // No files: resolveGraph hosts nothing for it, but still walks (and cycle-checks) its references.
      return { path: normalizePath(p), references, fileNames: [] };
    }
  };
  let nodes: ConfigNode[];
  try {
    nodes = resolveGraph(root, tolerant);
  } catch (e) {
    if (e instanceof EmptyGraphError && broken[0]) throw broken[0];
    throw e;
  }
  for (const e of broken) onBroken?.(e.configPath, e.detail);
  return nodes.map((n) => new ProjectHost(ts, n, inputs.get(pathKey(n.path))));
}

// Every project whose CURRENT Program contains `file` — the owner (file is one of its config
// roots) plus any sibling that pulls it in transitively via import. Program membership, not
// `ts.Symbol` identity: an imported file appears in `getSourceFiles()` even when it is not a
// config root of that project (test/project.test.ts:12-25), so this is the correct correlation
// for "which other projects already see this file", not "which one project owns it". The owner
// is always included by construction: its own fileNames are config roots of its own Program.
export function projectsSeeing(projects: ProjectHost[], file: string): ProjectHost[] {
  return projects.filter((p) => programSource(p.getProgram(), file) !== undefined);
}

/** Resolve an existing Program member, retaining its compiler spelling across filesystem aliases. */
export function programSource(program: TsProgram, file: string): TsSourceFile | undefined {
  const direct = program.getSourceFile(file);
  if (direct) return direct;
  const real = physical(file);
  if (real === undefined) return undefined;
  const target = program.getSourceFile(real);
  if (target) return target;
  return physicalProgramSources(program, real)[0];
}

function physical(name: string): string | undefined {
  try {
    return fs.realpathSync.native(name);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return undefined;
    throw error;
  }
}

/** All members of one physical source, in stable Program order (independent of input spelling). */
export function physicalProgramSources(program: TsProgram, file: string): TsSourceFile[] {
  return physicalSourceLookup(program)(file);
}

/** Reuse the ordered physical membership scan within one synchronous operation only. */
export function physicalSourceLookup(program: TsProgram): (file: string) => TsSourceFile[] {
  let groups: Map<string, TsSourceFile[]> | undefined;
  return file => {
    // Resolve each input anew, including missing targets; never retain an alias across requests.
    const real = physical(file);
    if (real === undefined) return [];
    if (!groups) {
      const ordered = new Map<string, TsSourceFile[]>();
      for (const source of program.getSourceFiles()) {
        const candidate = physical(source.fileName);
        if (candidate === undefined) continue;
        const key = pathKey(candidate);
        const members = ordered.get(key);
        if (members) members.push(source);
        else ordered.set(key, [source]);
      }
      groups = ordered;
    }
    return groups.get(pathKey(real)) ?? [];
  };
}

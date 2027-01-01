import { statSync } from 'node:fs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { dirname } from 'node:path';
import { buildProjectTable, type ConfigTopology, describeBrokenConfig, projectsSeeing, readConfigWith, type ProjectHost } from '../compiler/project.js';
import { inputsUnchanged, readConfigTracked } from '../compiler/config-inputs.js';
import { resolveTypeScript } from '../compiler/resolve-typescript.js';
import { collectDiagnostics } from '../compiler/diagnostics.js';
import type { ScriptVersions } from '../compiler/snapshot-host.js';
import type { TsModule } from '../compiler/ts-types.js';
import { NoOwnerError, resolveOwner } from '../core/ownership.js';
import { normalizePath, pathKey } from '../core/paths.js';
import { TsconfigCycleError } from '../core/tsconfig-graph.js';
import { cutUnits } from '../core/text.js';
import { LineIndex, describeSpan, resolveToken, type Token } from '../core/position.js';
import type { FailedProject, RawHit } from '../core/results.js';
import { FileNotFoundError, InvalidArgumentError, InvalidTsconfigError } from '../core/request-errors.js';
import type { Diagnostic } from '../core/types.js';
import { errorCodeOf } from '../core/error-codes.js';

export const workerCancellation = new AsyncLocalStorage<AbortSignal>();

export async function diagnosticCheckpoint(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
  workerCancellation.getStore()?.throwIfAborted();
}

export type WorkerState = {
  workspaceId: string;
  tsconfigPath: string;
  version: string;
  resolvedFrom: string;
  ts: TsModule;
  projects?: ProjectHost[];
  /** Each yielding pass may still use hosts replaced by reload or config repair. */
  diagnosticPasses: Set<readonly ScriptVersions[]>;
  topology?: ConfigTopology;
  broken?: Map<string, string>; // config path -> the compiler's detail; see refreshProjects
  /** Most LanguageServices kept materialized between requests (TS_MCP_MAX_MATERIALIZED_PROJECTS). */
  maxMaterialized: number;
  /**
   * Each editId records its preview sequence and the tsconfigs it was computed against (owner + every project
   * seeing the file). Pinned projects are never evicted. Keyed by config path, not ProjectHost, so
   * a pin survives `reload` rebuilding the project table. The host owns editId liveness and prunes
   * this with `retainEdits`.
   */
  pins: Map<string, { previewSequence: number; projectKeys: Set<string> }>;
  lastSyncSequence: number;
};

export type WorkerRequest = { kind: string; [k: string]: unknown };
export type Handler = (state: WorkerState, req: WorkerRequest) => unknown | Promise<unknown>;

export const MAX_MATERIALIZED_ENV = 'TS_MCP_MAX_MATERIALIZED_PROJECTS';

/**
 * Generous on purpose: a cap below the project count makes every fan-out (projectsSeeing
 * materializes all projects) re-materialize the evicted ones on each request.
 */
export const DEFAULT_MAX_MATERIALIZED = 32;

/** Unset/empty => the default; anything but a positive decimal integer is refused (the worker fails `init`). */
export function parseMaxMaterialized(raw: string | undefined): number {
  if (raw === undefined || raw === '') return DEFAULT_MAX_MATERIALIZED;
  if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
    throw new InvalidArgumentError(`${MAX_MATERIALIZED_ENV} must be a positive integer (the most projects kept materialized); got ${JSON.stringify(raw)}`);
  }
  return Number(raw);
}

export function initState(tsconfigPath: string, workspaceId: string): WorkerState {
  const maxMaterialized = parseMaxMaterialized(process.env[MAX_MATERIALIZED_ENV]);
  const r = resolveTypeScript(dirname(tsconfigPath));
  return {
    workspaceId,
    tsconfigPath,
    version: r.version,
    resolvedFrom: r.resolvedFrom,
    ts: r.ts,
    diagnosticPasses: new Set(),
    maxMaterialized,
    pins: new Map(),
    lastSyncSequence: 0,
  };
}

export function isPositiveSequence(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/** Pin the contributing projects before returning a completed preview to the host. */
export function pinEdit(state: WorkerState, editId: string, previewSequence: number, projects: ProjectHost[]): void {
  state.pins.set(editId, { previewSequence, projectKeys: new Set(projects.map((p) => pathKey(p.node.path))) });
}

/** Only a newer snapshot that covers a finished preview can retire its pin. */
export function retainEdits(state: WorkerState, snapshot: {
  editIds: string[];
  issuedThrough: number;
  pendingSequences: number[];
  syncSequence: number;
}): void {
  if (snapshot.syncSequence <= state.lastSyncSequence) return;
  const live = new Set(snapshot.editIds);
  const pending = new Set(snapshot.pendingSequences);
  for (const [id, { previewSequence }] of state.pins) {
    if (previewSequence <= snapshot.issuedThrough && !pending.has(previewSequence) && !live.has(id)) {
      state.pins.delete(id);
    }
  }
  state.lastSyncSequence = snapshot.syncSequence;
}

/**
 * LRU eviction: while more than `maxMaterialized` LanguageServices are held, release the least
 * recently used one that no outstanding editId pins. Pinned projects are never evicted, so the
 * count may stay above the cap. Call only between requests (handlers.ts `handle`): a request paused
 * at an await may still hold a LanguageService. Returns the evicted projects.
 */
export function enforceCap(state: WorkerState): ProjectHost[] {
  const live = (state.projects ?? []).filter((p) => p.materialized);
  let excess = live.length - state.maxMaterialized;
  if (excess <= 0) return [];
  const pinned = new Set<string>();
  for (const { projectKeys } of state.pins.values()) for (const k of projectKeys) pinned.add(k);
  const evicted: ProjectHost[] = [];
  for (const p of live.filter((q) => !pinned.has(pathKey(q.node.path))).sort((a, b) => a.lastUsed - b.lastUsed)) {
    if (excess <= 0) break;
    p.evict();
    evicted.push(p);
    excess--;
  }
  return evicted;
}

// Config is read lazily on first use; each project's LanguageService is materialized
// lazily on top of that (ProjectHost.materialize). A build starts the broken set afresh: a sibling
// whose tsconfig cannot be read is skipped (it has no host) and remembered in `state.broken`, so it
// is reported in `failed` and retried by refreshProjects; only a root failure makes the build throw.
// This is the FIRST build (and the one after `reload`): no last-good node exists yet. A rebuild of a
// live table (refreshProjects' repair branch) keeps each broken project's last-good node instead.
export function projectsOf(state: WorkerState): ProjectHost[] {
  if (!state.projects) {
    const broken = new Map<string, string>();
    const table = buildProjectTable(state.ts, state.tsconfigPath, (path, detail) => broken.set(path, detail));
    state.projects = table.projects;
    state.topology = table.topology;
    state.broken = broken;
  }
  return state.projects;
}

// The file set is NOT frozen at load: files created or deleted since then must be seen. Re-read
// each project's tsconfig (same paths) whose recorded inputs (config files + globbed directories,
// see compiler/config-inputs.ts) stat differently, and swap the new fileNames/options into the
// live ProjectHosts; their LanguageServices read those on each program sync. A changed reference
// graph is a different shape: that is what the `reload` request is for.
//
// A project whose config cannot be read keeps its last-good node (its program stays queryable),
// is remembered in `state.broken`, and is reported by every fan-out via `failed`. The entry
// clears the next time the config reads cleanly.
// A broken project with NO host (it was already broken when the graph was built) is re-read too;
// once it parses, the graph is rebuilt from disk so the project (and whatever it references) joins.
// A project broken AT that rebuild keeps its last-good node (and so its host, its InvalidTsconfig
// attribution and its last-good references) rather than dropping to NoOwner.
export type { FailedProject };

export function refreshProjects(state: WorkerState): { projects: ProjectHost[]; topology: ConfigTopology; failed: FailedProject[] } {
  const result = () => ({ projects: projectsOf(state), topology: state.topology!, failed: failedOf(state) });
  if (!state.projects) return result(); // the build itself reads current disk state
  const tracked = readConfigTracked(state.ts);
  const broken = (state.broken ??= new Map<string, string>());
  const hosted = new Set(state.projects.map((p) => pathKey(p.node.path)));
  for (const p of state.projects) {
    // Unchanged config files and globbed directories cannot yield a different node: skip the
    // re-read. A broken project is always re-read (its inputs are the last-GOOD read's, so they
    // cannot say whether the breakage was repaired).
    if (p.inputs && !broken.has(p.node.path) && inputsUnchanged(p.inputs)) continue;
    try {
      const r = tracked(p.node.path);
      p.refresh(r.node, r.inputs);
      broken.delete(p.node.path);
    } catch (e) {
      if (!(e instanceof InvalidTsconfigError)) throw e;
      broken.set(p.node.path, e.detail);
    }
  }
  const read = readConfigWith(state.ts);
  for (const [path] of broken) {
    if (hosted.has(pathKey(path))) continue;
    try {
      read(path);
    } catch (e) {
      if (!(e instanceof InvalidTsconfigError)) throw e;
      broken.set(path, describeBrokenConfig(state.ts, e).detail); // the same detail buildProjects reported
      continue;
    }
    // repaired: rebuild the graph. A project broken right now keeps its last-good node through the
    // rebuild (buildProjects' `lastGood`), exactly as the loop above keeps it. Should the rebuild
    // itself fail (the root broke meanwhile, or the repair introduced a reference cycle), keep
    // answering from the current table rather than leave the worker with none. A cycle stays
    // attributed to the repaired config: it remains broken and unhosted, so every later refresh
    // re-reads it, re-attempts the rebuild and reports the cycle again until it is broken.
    const current = state.projects;
    const snapshot = new Map(current.map((p) => [pathKey(p.node.path), { node: p.node, inputs: p.inputs }]));
    try {
      const fresh = new Map<string, string>();
      const table = buildProjectTable(
        state.ts,
        state.tsconfigPath,
        (p, detail) => fresh.set(p, detail),
        (p) => snapshot.get(pathKey(p)),
      );
      state.projects = table.projects;
      state.topology = table.topology;
      state.broken = fresh;
      return result();
    } catch (e) {
      if (e instanceof TsconfigCycleError) {
        broken.set(path, `${e.message} (it is not loaded until the cycle is broken)`);
      } else if (e instanceof InvalidTsconfigError) {
        broken.set(path, `Rebuild failed: ${e.message}`);
      } else {
        throw e;
      }
      break;
    }
  }
  return result();
}

export function failedOf(state: WorkerState): FailedProject[] {
  return [...(state.broken ?? new Map<string, string>())].map(([project, detail]) => ({
    project,
    code: 'InvalidTsconfig' as const,
    message: new InvalidTsconfigError(project, detail).message,
  }));
}

/** One read's compiler failures. Completed empty contributions count; membership misses do not. */
export function readFanout(projects: ProjectHost[], initial: FailedProject[]) {
  const failed = initial.map(f => ({ ...f }));
  const reported = new Set(failed.map(f => pathKey(f.project)));
  const errors = new Map<ProjectHost, unknown>();
  const membership = new Map<ProjectHost, boolean>();
  const fail = (p: ProjectHost, error: unknown): void => {
    if (errors.has(p)) return;
    errors.set(p, error);
    const key = pathKey(p.node.path);
    if (!reported.has(key)) {
      reported.add(key);
      failed.push({ project: p.node.path, code: errorCodeOf(error), message: error instanceof Error ? error.message : String(error) });
    }
  };
  const attempt = <T>(p: ProjectHost, work: () => T): { ok: true; value: T } | { ok: false } => {
    if (errors.has(p)) return { ok: false };
    try {
      return { ok: true, value: work() };
    } catch (error) {
      fail(p, error);
      return { ok: false };
    }
  };
  const assertAnswered = (count: number): void => {
    if (count > 0) return;
    for (const p of projects) if (errors.has(p)) throw errors.get(p);
  };
  // All calls in this request address one physical source, possibly with its compiler spelling.
  const seeing = (ps: ProjectHost[], file: string): ProjectHost[] => ps.filter(p => {
    if (errors.has(p)) return false;
    if (!membership.has(p)) {
      const result = attempt(p, () => projectsSeeing([p], file).length > 0);
      if (!result.ok) return false;
      membership.set(p, result.value);
    }
    return membership.get(p)!;
  });
  const discover = (ps: ProjectHost[], file: string): ProjectHost | undefined => {
    const matches = seeing(ps, file);
    assertAnswered(matches.length);
    return matches[0];
  };
  return { failed, fail, attempt, assertAnswered, seeing, discover };
}

/** Projects that are not currently broken: what a fan-out may consult. */
export function healthy(state: WorkerState, ps: ProjectHost[]): ProjectHost[] {
  return ps.filter((p) => !state.broken?.has(p.node.path));
}

/** A request whose owner is the broken project cannot be answered honestly. */
export function assertOwnerHealthy(state: WorkerState, owner: ProjectHost): void {
  const detail = state.broken?.get(owner.node.path);
  if (detail !== undefined) throw new InvalidTsconfigError(owner.node.path, detail);
}

/**
 * A path no project owns may simply not exist, or name a directory: say which, rather than NoOwner.
 * Returns normally for an existing regular file (the caller keeps its NoOwner). Called only on an
 * owner miss, so an owned path never pays for the stat.
 */
export function assertIsFile(file: string): void {
  const s = statSync(file, { throwIfNoEntry: false });
  if (s === undefined) throw new FileNotFoundError(file);
  if (s.isDirectory()) throw new InvalidArgumentError(`${file} is a directory, not a file`);
}

/**
 * The owning project. On a miss a missing path is FileNotFound and a directory InvalidArgument; only
 * an existing unowned file is NoOwner (so ownerOf's refresh-and-retry and resolveReader's membership
 * fallback still see NoOwner for a file created since load).
 */
export function resolveIn(ps: ProjectHost[], file: string): ProjectHost {
  const f = normalizePath(file);
  let node: ProjectHost['node'];
  try {
    node = resolveOwner(f, ps.map((p) => p.node));
  } catch (e) {
    if (e instanceof NoOwnerError) assertIsFile(f);
    throw e;
  }
  return ps.find((p) => p.node.path === node.path)!;
}

/**
 * A final NoOwner (after the refresh-and-retry) also names the projects that were broken when the
 * graph was built: they have no host, so no owner rule can see their files, and a message listing
 * only the healthy projects would hide why. A broken project that HAS a host still owns its files
 * (assertOwnerHealthy reports it), so it is not listed here.
 */
function withUnloaded(state: WorkerState, e: unknown): unknown {
  if (!(e instanceof NoOwnerError)) return e;
  const hosted = new Set((state.projects ?? []).map((p) => pathKey(p.node.path)));
  const unloaded = [...(state.broken?.keys() ?? [])].filter((path) => !hosted.has(pathKey(path)));
  return unloaded.length === 0 ? e : new NoOwnerError(e.file, e.registered, unloaded);
}

// Cheap per-file requests: try the current set; only when NO project owns the file (it may have
// been created since load) refresh once and retry.
export function ownerOf(state: WorkerState, file: string): ProjectHost {
  let owner: ProjectHost;
  try {
    owner = resolveIn(projectsOf(state), file);
  } catch (e) {
    if (!(e instanceof NoOwnerError)) throw e;
    try {
      owner = resolveIn(refreshProjects(state).projects, file);
    } catch (retry) {
      throw withUnloaded(state, retry);
    }
  }
  assertOwnerHealthy(state, owner);
  return owner;
}

/**
 * The READ rule (writers and diagnostics keep the owner rule): the owner answers when there is one,
 * and a broken owner is still an error. A file no project owns but some loaded program CONTAINS (a
 * lib `.d.ts`, an import-only file) is answered by the first healthy project in `ps` (graph order)
 * whose program has it, so every hit a read tool emits is valid input to the next read call.
 * Neither owned nor contained: the owner error stands.
 */
export function resolveReader(
  state: WorkerState,
  ps: ProjectHost[],
  file: string,
  discover: (projects: ProjectHost[], file: string) => ProjectHost | undefined,
): ProjectHost {
  let owner: ProjectHost;
  try {
    owner = resolveIn(ps, file);
  } catch (e) {
    if (!(e instanceof NoOwnerError)) throw e;
    const reader = discover(healthy(state, ps), normalizePath(file));
    if (reader === undefined) throw e;
    return reader;
  }
  assertOwnerHealthy(state, owner);
  return owner;
}

export const strictDiscovery = (ps: ProjectHost[], file: string): ProjectHost | undefined =>
  ps.find(p => projectsSeeing([p], file).length > 0);

/** `ownerOf` for READ requests: `resolveReader` over the current set, refreshing once on a miss. */
export function readerOf(state: WorkerState, file: string): ProjectHost {
  try {
    return resolveReader(state, projectsOf(state), file, strictDiscovery);
  } catch (e) {
    if (!(e instanceof NoOwnerError)) throw e;
    try {
      return resolveReader(state, refreshProjects(state).projects, file, strictDiscovery);
    } catch (retry) {
      throw withUnloaded(state, retry);
    }
  }
}

// The compiler asserts (or answers nonsense) on out-of-range offsets; reject them here with an
// attributable error instead. Bounds come from the OWNER's program source file, not a fresh disk
// read: `getProgram()` synchronizes host data first, so `sf.text` is exactly the snapshot the
// language-service call that follows will index. Amendment A1 (ts.sys.readFile is the one
// BOM-stripped text source) makes the two offset SPACES identical, but only reading through the
// program makes it the same text INSTANT — between an `invalidate` bump and the next sync, disk
// and snapshot can differ. It also costs no extra work: all call sites already force
// `getProgram()` (projectsSeeing, or the language-service entry point).
// A missing source file means the owner lists `file` as a config root but its getScriptSnapshot
// returned undefined (unreadable/absent). Say so, rather than folding it into `len = 0` where
// `position: 0` silently passes and everything else is rejected against the bogus range [0, 0].
// The wording deliberately avoids the word "position" so the range assertions in
// test/read-tools.test.ts cannot absorb it.
export function sourceOf(owner: ProjectHost, file: string): string {
  return owner.sourceFile(file).text;
}

export function checkedPosition(owner: ProjectHost, file: string, raw: unknown): number {
  const len = sourceOf(owner, file).length;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0 || raw > len) {
    throw new InvalidArgumentError(`position must be an integer offset in [0, ${len}] for ${file}; got ${String(raw)}`);
  }
  return raw;
}

export type Located = { position: number; at: { line: number; character: number }; occurrences?: number };

/**
 * Resolve the request's position against the OWNER's program text (one snapshot for the whole
 * request). Agents send `line` + `text` (+ `occurrence`); the worker-internal offset form
 * (`position`) stays for raw worker callers. `occurrences` is reported only when the agent did not
 * choose one and the token repeats on the line.
 */
export function locate(owner: ProjectHost, file: string, req: WorkerRequest): Located {
  const { index, tokens } = owner.sourcePositions(file);
  if (req.position !== undefined && (req.line !== undefined || req.text !== undefined || req.occurrence !== undefined)) {
    throw new InvalidArgumentError('give either `position` or `line`+`text`, not both');
  }
  if (req.line !== undefined) {
    if (typeof req.text !== 'string' || req.text.length === 0) {
      throw new InvalidArgumentError('`text` is required with `line`: the identifier on that line');
    }
    const r = resolveToken(index, {
      line: Number(req.line),
      text: req.text,
      occurrence: req.occurrence === undefined ? undefined : Number(req.occurrence),
    }, tokens);
    return {
      position: r.offset,
      at: { line: r.line, character: r.character },
      ...(req.occurrence === undefined && r.occurrences > 1 ? { occurrences: r.occurrences } : {}),
    };
  }
  const position = checkedPosition(owner, file, req.position);
  return { position, at: index.positionAt(position) };
}

/**
 * One factory per request: builds `RawHit`s from compiler spans, caching each file's line index and
 * token list so a 500-hit answer lexes each file once.
 */
export function hitFactory(): (p: ProjectHost, fileName: string, start: number, length: number, w?: boolean) => RawHit {
  const cache = new Map<string, { index: LineIndex; tokens: Token[] }>();
  return (p, fileName, start, length, w) => {
    const file = normalizePath(fileName);
    const key = pathKey(file);
    let entry = cache.get(key);
    if (!entry) {
      entry = p.sourcePositions(fileName);
      cache.set(key, entry);
    }
    const d = describeSpan(entry.index, entry.tokens, start, length);
    return {
      file,
      start,
      length,
      line: d.line,
      character: d.character,
      text: d.text,
      src: cutUnits(entry.index.lineText(d.line).trim(), 160),
      ...(d.occ > 1 ? { occ: d.occ } : {}),
      ...(w ? { w: true as const } : {}),
    };
  };
}

// Each file is answered by the project that OWNS it; a file no project owns is reported as
// `unchecked` rather than silently treated as clean. Used for BOTH halves of diagnosticsDelta so
// before and after are computed under the same compiler options.
// Yields to the event loop after each file (a large preview's diagnostics pass otherwise runs to
// completion synchronously, starving every other request queued to this workspace's worker).
export async function diagnosticsByOwner(
  state: WorkerState,
  files: string[],
): Promise<{ diagnostics: Diagnostic[]; unchecked: string[] }> {
  const diagnostics: Diagnostic[] = [];
  const unchecked: string[] = [];
  for (const f of files) {
    let owner: ProjectHost;
    try {
      owner = ownerOf(state, f);
    } catch (e) {
      // no owner, no such file (a rename's before/after batch names files that exist on only one
      // side), or an owner whose tsconfig is broken (reported by the fan-outs via `failed`): the
      // file cannot be checked honestly, so it is `unchecked` rather than failing the whole batch
      if (e instanceof NoOwnerError || e instanceof FileNotFoundError || e instanceof InvalidTsconfigError) {
        unchecked.push(f);
        continue;
      }
      throw e;
    }
    for (const diagnostic of collectDiagnostics(owner.getLanguageService(), state.ts, [f])) {
      diagnostics.push(diagnostic);
    }
    await diagnosticCheckpoint();
  }
  return { diagnostics, unchecked };
}

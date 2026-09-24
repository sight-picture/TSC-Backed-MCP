import { dirname } from 'node:path';
import { buildProjects, projectsSeeing, readConfigWith, type ProjectHost } from '../compiler/project.js';
import { inputsUnchanged, readConfigTracked } from '../compiler/config-inputs.js';
import { resolveTypeScript } from '../compiler/resolve-typescript.js';
import { collectDiagnostics } from '../compiler/diagnostics.js';
import { NoOwnerError, resolveOwner } from '../core/ownership.js';
import { normalizePath, pathKey } from '../core/paths.js';
import { LineIndex, codeIdentifiers, describeSpan, resolveToken, type Token } from '../core/position.js';
import type { FailedProject, RawHit } from '../core/results.js';
import { InvalidArgumentError, InvalidTsconfigError, SourceUnreadableError } from '../core/request-errors.js';
import type { Diagnostic } from '../core/types.js';

export type WorkerState = {
  workspaceId: string;
  tsconfigPath: string;
  version: string;
  resolvedFrom: string;
  ts: unknown;
  projects?: ProjectHost[];
  broken?: Map<string, string>; // config path -> the compiler's detail; see refreshProjects
};

export type WorkerRequest = { kind: string; [k: string]: unknown };
export type Handler = (state: WorkerState, req: WorkerRequest) => unknown | Promise<unknown>;

export function initState(tsconfigPath: string, workspaceId: string): WorkerState {
  const r = resolveTypeScript(dirname(tsconfigPath));
  return { workspaceId, tsconfigPath, version: r.version, resolvedFrom: r.resolvedFrom, ts: r.ts };
}

// Config is read lazily on first use; each project's LanguageService is materialized
// lazily on top of that (ProjectHost.materialize). A build starts the broken set afresh: a sibling
// whose tsconfig cannot be read is skipped (it has no host) and remembered in `state.broken`, so it
// is reported in `failed` and retried by refreshProjects; only a root failure makes the build throw.
export function projectsOf(state: WorkerState): ProjectHost[] {
  if (!state.projects) {
    const broken = new Map<string, string>();
    state.projects = buildProjects(state.ts, state.tsconfigPath, (path, detail) => broken.set(path, detail));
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
export type { FailedProject };

export function refreshProjects(state: WorkerState): { projects: ProjectHost[]; failed: FailedProject[] } {
  if (!state.projects) return { projects: projectsOf(state), failed: failedOf(state) }; // the build itself reads current disk state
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
      broken.set(path, e.detail);
      continue;
    }
    // repaired: rebuild the graph. Should the rebuild itself fail (the root broke meanwhile), keep
    // answering from the current table rather than leave the worker with none.
    const current = state.projects;
    const currentBroken = broken;
    state.projects = undefined;
    try {
      return { projects: projectsOf(state), failed: failedOf(state) };
    } catch (e) {
      state.projects = current;
      state.broken = currentBroken;
      if (!(e instanceof InvalidTsconfigError)) throw e; // e.g. the repair introduced a reference cycle: say so
      break;
    }
  }
  return { projects: state.projects, failed: failedOf(state) };
}

export function failedOf(state: WorkerState): FailedProject[] {
  return [...(state.broken ?? new Map<string, string>())].map(([project, detail]) => ({
    project,
    code: 'InvalidTsconfig' as const,
    message: new InvalidTsconfigError(project, detail).message,
  }));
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

export function resolveIn(ps: ProjectHost[], file: string): ProjectHost {
  const node = resolveOwner(normalizePath(file), ps.map((p) => p.node));
  return ps.find((p) => p.node.path === node.path)!;
}

// Cheap per-file requests: try the current set; only when NO project owns the file (it may have
// been created since load) refresh once and retry.
export function ownerOf(state: WorkerState, file: string): ProjectHost {
  let owner: ProjectHost;
  try {
    owner = resolveIn(projectsOf(state), file);
  } catch (e) {
    if (!(e instanceof NoOwnerError)) throw e;
    owner = resolveIn(refreshProjects(state).projects, file);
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
export function resolveReader(state: WorkerState, ps: ProjectHost[], file: string): ProjectHost {
  let owner: ProjectHost;
  try {
    owner = resolveIn(ps, file);
  } catch (e) {
    if (!(e instanceof NoOwnerError)) throw e;
    const reader = healthy(state, ps).find((p) => projectsSeeing([p], normalizePath(file)).length > 0);
    if (reader === undefined) throw e;
    return reader;
  }
  assertOwnerHealthy(state, owner);
  return owner;
}

/** `ownerOf` for READ requests: `resolveReader` over the current set, refreshing once on a miss. */
export function readerOf(state: WorkerState, file: string): ProjectHost {
  try {
    return resolveReader(state, projectsOf(state), file);
  } catch (e) {
    if (!(e instanceof NoOwnerError)) throw e;
    return resolveReader(state, refreshProjects(state).projects, file);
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
  const sf = owner.getProgram().getSourceFile(file) as { text: string } | undefined;
  if (sf === undefined) {
    throw new SourceUnreadableError(`cannot read ${file}: project ${owner.node.path} lists it but no source text is available`);
  }
  return sf.text;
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
  const text = sourceOf(owner, file);
  const index = new LineIndex(text);
  if (req.line !== undefined) {
    if (typeof req.text !== 'string' || req.text.length === 0) {
      throw new InvalidArgumentError('`text` is required with `line`: the identifier on that line');
    }
    const r = resolveToken(index, {
      line: Number(req.line),
      text: req.text,
      occurrence: req.occurrence === undefined ? undefined : Number(req.occurrence),
    });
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
      const text = sourceOf(p, fileName);
      entry = { index: new LineIndex(text), tokens: codeIdentifiers(text) };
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
      src: entry.index.lineText(d.line).trim().slice(0, 160),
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
      // no owner, or an owner whose tsconfig is broken (reported by the fan-outs via `failed`): the
      // file cannot be checked honestly, so it is `unchecked` rather than failing the whole batch
      if (e instanceof NoOwnerError || e instanceof InvalidTsconfigError) {
        unchecked.push(f);
        continue;
      }
      throw e;
    }
    diagnostics.push(...collectDiagnostics(owner.getLanguageService(), state.ts, [f]));
    await new Promise<void>((r) => setImmediate(r));
  }
  return { diagnostics, unchecked };
}

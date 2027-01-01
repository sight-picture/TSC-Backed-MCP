import { beginRequest, endRequest, requestsInFlight } from '../compiler/project.js';
import { normalizePath } from '../core/paths.js';
import { InvalidArgumentError, UnknownRequestKindError } from '../core/request-errors.js';
import {
  diagnosticsByOwner,
  enforceCap,
  initState,
  isPositiveSequence,
  retainEdits,
  ownerOf,
  projectsOf,
  refreshProjects,
  type Handler,
  type WorkerRequest,
  type WorkerState,
} from './context.js';
import { DIAGNOSTICS_HANDLERS } from './handlers/diagnostics.js';
import { EDITS_HANDLERS } from './handlers/edits.js';
import { NAVIGATION_HANDLERS } from './handlers/navigation.js';
import { HIERARCHY_HANDLERS } from './handlers/hierarchy.js';
import { STRUCTURE_HANDLERS } from './handlers/structure.js';
import { SYMBOLS_HANDLERS } from './handlers/symbols.js';

export { initState };
export type { WorkerRequest, WorkerState };

// Kinds `dispatch` serves itself. A group module may not reuse one: it would never be reached.
const LIFECYCLE: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  ['ping', () => ({ ok: true })],
  ['info', (state) => ({ version: state.version, resolvedFrom: state.resolvedFrom, tsconfigPath: state.tsconfigPath })],
  [
    'scriptVersion',
    (state, req) => ({ version: ownerOf(state, String(req.file)).versions.version(normalizePath(String(req.file))) }),
  ],
  [
    'invalidate',
    (state, req) => {
      // Amendment A2: every apply/revert tells the worker which files it wrote so
      // mtime+size versioning cannot serve pre-edit text for a same-size, same-tick write.
      const files = req.fileNames;
      if (!Array.isArray(files)) throw new InvalidArgumentError('invalidate requires fileNames: string[]');
      const recipients = new Set(projectsOf(state).map((p) => p.versions));
      for (const pass of state.diagnosticPasses) for (const versions of pass) recipients.add(versions);
      for (const f of files) {
        const file = normalizePath(String(f));
        for (const versions of recipients) versions.bump(file);
      }
      return { invalidated: files.length };
    },
  ],
  [
    'reload',
    (state) => {
      // Graph-shape change (e.g. a newly referenced project): discard everything; rebuilt lazily.
      // `pins` is kept: staged previews live host-side and survive a reload (keyed by config path).
      state.projects = undefined;
      state.topology = undefined;
      state.broken = undefined;
      return { reloaded: true };
    },
  ],
  [
    'retainEdits',
    (state, req) => {
      const { editIds, issuedThrough, pendingSequences, syncSequence } = req;
      // Iterate every slot, including holes that Array.every would skip.
      if (!Array.isArray(editIds)) throw new InvalidArgumentError('retainEdits requires editIds: string[]');
      for (const id of editIds) {
        if (typeof id !== 'string') throw new InvalidArgumentError('retainEdits requires editIds: string[]');
      }
      if (issuedThrough !== 0 && !isPositiveSequence(issuedThrough)) {
        throw new InvalidArgumentError('retainEdits requires a nonnegative safe integer issuedThrough');
      }
      if (!Array.isArray(pendingSequences)) {
        throw new InvalidArgumentError('retainEdits requires pendingSequences: number[]');
      }
      for (const sequence of pendingSequences) {
        if (!isPositiveSequence(sequence) || sequence > issuedThrough) {
          throw new InvalidArgumentError('retainEdits requires positive safe pendingSequences up to issuedThrough');
        }
      }
      if (!isPositiveSequence(syncSequence)) {
        throw new InvalidArgumentError('retainEdits requires a positive safe integer syncSequence');
      }
      retainEdits(state, { editIds, issuedThrough, pendingSequences, syncSequence });
      return { pinned: state.pins.size };
    },
  ],
  [
    'projects',
    (state) => {
      // What the workspace resolved to: one entry per file-bearing project (solution roots contribute none).
      // Refreshes first so fileCount is current and a project whose config stopped parsing is reported.
      const { projects, failed } = refreshProjects(state);
      return {
        projects: projects.map((p) => ({ path: p.node.path, fileCount: p.node.fileNames.length })),
        ...(failed.length > 0 ? { failed } : {}),
      };
    },
  ],
  [
    'diagnostics',
    async (state, req) => {
      // Diagnostics of files an apply just wrote (the "after" half of diagnosticsDelta).
      const files = req.fileNames;
      if (!Array.isArray(files)) throw new InvalidArgumentError('diagnostics requires fileNames: string[]');
      return await diagnosticsByOwner(state, files.map((x) => normalizePath(String(x))));
    },
  ],
]);

// Test-only fault-injection kinds (`boom`, `crash`): served only when the test suite sets this
// (vitest.config.ts test.env; forked workers inherit it). A production worker answers them as unknown.
const DEBUG_KINDS = process.env.TS_MCP_DEBUG_KINDS === '1';
const DEBUG: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  [
    'boom',
    () => {
      throw new Error('Debug Failure. Simulated compiler assertion.');
    },
  ],
  ['crash', () => process.exit(7)], // simulates an OOM / hard death
]);

class WorkerKindCollisionError extends Error {
  constructor(kind: string) {
    super(`worker handler kind collides with a lifecycle kind: ${kind}`);
    this.name = 'WorkerKindCollisionError';
  }
}

/** Merge the group modules' handlers; a kind registered twice, or one `dispatch` serves itself, is refused. */
export function buildRegistry(groups: readonly ReadonlyMap<string, Handler>[]): ReadonlyMap<string, Handler> {
  const registry = new Map<string, Handler>();
  for (const group of groups) {
    for (const [kind, handler] of group) {
      if (LIFECYCLE.has(kind) || DEBUG.has(kind)) throw new WorkerKindCollisionError(kind);
      if (registry.has(kind)) throw new Error(`duplicate worker handler registered for kind ${kind}`);
      registry.set(kind, handler);
    }
  }
  return registry;
}

const REGISTRY = buildRegistry([NAVIGATION_HANDLERS, SYMBOLS_HANDLERS, HIERARCHY_HANDLERS, DIAGNOSTICS_HANDLERS, STRUCTURE_HANDLERS, EDITS_HANDLERS]);

/** Every kind served by a group module (lifecycle kinds are in `LIFECYCLE`). */
export function registeredKinds(): string[] {
  return [...REGISTRY.keys()].sort();
}

// Every request is one sync scope (compiler/project.ts beginRequest): programs sync at most once
// per project per request instead of once per LanguageService call. The scope opens synchronously,
// before any mutation a request makes (invalidate's bumps), so those land in a fresh epoch.
// LRU eviction runs at request boundaries only, and only once NO request is open: `handle` yields
// (context.ts diagnosticsByOwner), and a request paused there may resume using a LanguageService
// it already fetched; evicting under it would dispose it mid-use.
export async function handle(state: WorkerState, req: WorkerRequest): Promise<unknown> {
  beginRequest();
  try {
    return await dispatch(state, req);
  } finally {
    endRequest();
    if (requestsInFlight() === 0) enforceCap(state);
  }
}

async function dispatch(state: WorkerState, req: WorkerRequest): Promise<unknown> {
  const handler = LIFECYCLE.get(req.kind) ?? (DEBUG_KINDS ? DEBUG.get(req.kind) : undefined) ?? REGISTRY.get(req.kind);
  if (!handler) throw new UnknownRequestKindError(req.kind);
  return handler(state, req);
}

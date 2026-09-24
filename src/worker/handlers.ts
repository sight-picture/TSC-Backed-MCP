import { beginRequest, endRequest, requestsInFlight } from '../compiler/project.js';
import { normalizePath } from '../core/paths.js';
import { InvalidArgumentError, UnknownRequestKindError } from '../core/request-errors.js';
import {
  diagnosticsByOwner,
  enforceCap,
  initState,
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

const REGISTRY = new Map<string, Handler>();
for (const group of [NAVIGATION_HANDLERS, SYMBOLS_HANDLERS, HIERARCHY_HANDLERS, DIAGNOSTICS_HANDLERS, STRUCTURE_HANDLERS, EDITS_HANDLERS]) {
  for (const [kind, handler] of group) {
    if (REGISTRY.has(kind)) throw new Error(`duplicate worker handler registered for kind ${kind}`);
    REGISTRY.set(kind, handler);
  }
}

// Test-only fault-injection kinds (`boom`, `crash`): served only when the test suite sets this
// (vitest.config.ts test.env; forked workers inherit it). A production worker answers them as unknown.
const DEBUG_KINDS = process.env.TS_MCP_DEBUG_KINDS === '1';

/** Every kind served by a group module (lifecycle kinds live in `handle` itself). */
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
  switch (req.kind) {
    case 'ping':
      return { ok: true };
    case 'info':
      return { version: state.version, resolvedFrom: state.resolvedFrom, tsconfigPath: state.tsconfigPath };
    case 'scriptVersion':
      return { version: ownerOf(state, String(req.file)).versions.version(normalizePath(String(req.file))) };
    case 'invalidate': {
      // Amendment A2: every apply/revert tells the worker which files it wrote so
      // mtime+size versioning cannot serve pre-edit text for a same-size, same-tick write.
      const files = req.fileNames;
      if (!Array.isArray(files)) throw new InvalidArgumentError('invalidate requires fileNames: string[]');
      // A file may belong to several projects (or none yet): bump it in all of them.
      for (const p of projectsOf(state)) for (const f of files) p.versions.bump(normalizePath(String(f)));
      return { invalidated: files.length };
    }
    case 'reload':
      // Graph-shape change (e.g. a newly referenced project): discard everything; rebuilt lazily.
      // `pins` is kept: staged previews live host-side and survive a reload (keyed by config path).
      state.projects = undefined;
      state.broken = undefined;
      return { reloaded: true };
    case 'retainEdits': {
      // The host's live staged editIds (host/runtime.ts #syncPins): unpin every other preview.
      const ids = req.editIds;
      if (!Array.isArray(ids)) throw new InvalidArgumentError('retainEdits requires editIds: string[]');
      retainEdits(state, ids.map(String));
      return { pinned: state.pins.size };
    }
    case 'projects': {
      // What the workspace resolved to: one entry per file-bearing project (solution roots contribute none).
      // Refreshes first so fileCount is current and a project whose config stopped parsing is reported.
      const { projects, failed } = refreshProjects(state);
      return {
        projects: projects.map((p) => ({ path: p.node.path, fileCount: p.node.fileNames.length })),
        ...(failed.length > 0 ? { failed } : {}),
      };
    }
    case 'diagnostics': {
      // Diagnostics of files an apply just wrote (the "after" half of diagnosticsDelta).
      const files = req.fileNames;
      if (!Array.isArray(files)) throw new InvalidArgumentError('diagnostics requires fileNames: string[]');
      return await diagnosticsByOwner(state, files.map((x) => normalizePath(String(x))));
    }
    default: {
      if (DEBUG_KINDS) {
        if (req.kind === 'boom') throw new Error('Debug Failure. Simulated compiler assertion.');
        if (req.kind === 'crash') process.exit(7); // simulates an OOM / hard death
      }
      const handler = REGISTRY.get(req.kind);
      if (!handler) throw new UnknownRequestKindError(req.kind);
      return handler(state, req);
    }
  }
}

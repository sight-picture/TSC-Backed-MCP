import { dirname } from 'node:path';
import { buildProjects, type ProjectHost } from '../compiler/project.js';
import { resolveTypeScript } from '../compiler/resolve-typescript.js';
import { resolveOwner } from '../core/ownership.js';
import { normalizePath } from '../core/paths.js';

export type WorkerState = {
  tsconfigPath: string;
  version: string;
  ts: unknown;
  projects?: ProjectHost[];
};

export function initState(tsconfigPath: string): WorkerState {
  const r = resolveTypeScript(dirname(tsconfigPath));
  return { tsconfigPath, version: r.version, ts: r.ts };
}

export type WorkerRequest = { kind: string; [k: string]: unknown };

// Config is read lazily on first use; each project's LanguageService is materialized
// lazily on top of that (ProjectHost.materialize).
function projects(state: WorkerState): ProjectHost[] {
  state.projects ??= buildProjects(state.ts, state.tsconfigPath);
  return state.projects;
}

function ownerOf(state: WorkerState, file: string): ProjectHost {
  const ps = projects(state);
  const node = resolveOwner(normalizePath(file), ps.map((p) => p.node));
  return ps.find((p) => p.node.path === node.path)!;
}

export function handle(state: WorkerState, req: WorkerRequest): unknown {
  switch (req.kind) {
    case 'ping':
      return { ok: true };
    case 'info':
      return { version: state.version, tsconfigPath: state.tsconfigPath };
    case 'scriptVersion':
      return { version: ownerOf(state, String(req.file)).versions.version(normalizePath(String(req.file))) };
    case 'invalidate': {
      // Amendment A2: every apply/revert tells the worker which files it wrote so
      // mtime+size versioning cannot serve pre-edit text for a same-size, same-tick write.
      const files = req.fileNames;
      if (!Array.isArray(files)) throw new Error('invalidate requires fileNames: string[]');
      // A file may belong to several projects (or none yet): bump it in all of them.
      for (const p of projects(state)) for (const f of files) p.versions.bump(normalizePath(String(f)));
      return { invalidated: files.length };
    }
    case 'documentSymbols': {
      const file = normalizePath(String(req.file));
      const tree = ownerOf(state, file).getLanguageService().getNavigationTree(file);
      const symbols: { name: string; kind: string }[] = [];
      for (const child of tree?.childItems ?? []) symbols.push({ name: child.text, kind: child.kind });
      return { symbols };
    }
    case 'boom':
      throw new Error('Debug Failure. Simulated compiler assertion.');
    case 'crash':
      process.exit(7); // simulates an OOM / hard death
    // eslint-disable-next-line no-fallthrough
    default:
      throw new Error(`unknown request kind: ${req.kind}`);
  }
}

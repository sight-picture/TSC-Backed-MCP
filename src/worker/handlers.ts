import { dirname } from 'node:path';
import { buildProjects, type ProjectHost } from '../compiler/project.js';
import { resolveTypeScript } from '../compiler/resolve-typescript.js';
import { resolveOwner } from '../core/ownership.js';
import { buildRenamePreview } from '../compiler/edits.js';
import { capList } from '../core/caps.js';
import { normalizePath } from '../core/paths.js';

export type WorkerState = {
  workspaceId: string;
  tsconfigPath: string;
  version: string;
  resolvedFrom: string;
  ts: unknown;
  projects?: ProjectHost[];
};

export function initState(tsconfigPath: string, workspaceId: string): WorkerState {
  const r = resolveTypeScript(dirname(tsconfigPath));
  return { workspaceId, tsconfigPath, version: r.version, resolvedFrom: r.resolvedFrom, ts: r.ts };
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

// The compiler asserts (or answers nonsense) on out-of-range offsets; reject them here with an
// attributable error instead. Text comes from ts.sys.readFile: the same BOM-stripped source the
// LanguageService snapshot uses (amendment A1), so the offset space is identical.
function checkedPosition(state: WorkerState, file: string, raw: unknown): number {
  const ts = state.ts as { sys: { readFile(f: string): string | undefined } };
  const len = ts.sys.readFile(file)?.length ?? 0;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0 || raw > len) {
    throw new Error(`position must be an integer offset in [0, ${len}] for ${file}; got ${String(raw)}`);
  }
  return raw;
}

export function handle(state: WorkerState, req: WorkerRequest): unknown {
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
      if (!Array.isArray(files)) throw new Error('invalidate requires fileNames: string[]');
      // A file may belong to several projects (or none yet): bump it in all of them.
      for (const p of projects(state)) for (const f of files) p.versions.bump(normalizePath(String(f)));
      return { invalidated: files.length };
    }
    case 'projects':
      // What the workspace resolved to: one entry per file-bearing project (solution roots contribute none).
      return {
        projects: projects(state).map((p) => ({ path: p.node.path, fileCount: p.node.fileNames.length })),
      };
    case 'documentSymbols': {
      const file = normalizePath(String(req.file));
      const tree = ownerOf(state, file).getLanguageService().getNavigationTree(file);
      const symbols: { name: string; kind: string; start: number }[] = [];
      for (const child of tree?.childItems ?? []) {
        // nameSpan is the identifier itself (what find_references/rename take as a position); some
        // items (e.g. `export default`) have none, so fall back to the whole span.
        const span = child.nameSpan ?? child.spans?.[0];
        symbols.push({ name: child.text, kind: child.kind, start: span?.start ?? 0 });
      }
      return { symbols };
    }
    case 'findReferences': {
      const file = normalizePath(String(req.file));
      const position = checkedPosition(state, file, req.position);
      const owner = ownerOf(state, file);
      const hits = (owner.getLanguageService().getReferencesAtPosition(file, position) ?? []).map(
        (r: { fileName: string; textSpan: { start: number; length: number } }) => ({
          file: normalizePath(r.fileName),
          start: r.textSpan.start,
          length: r.textSpan.length,
        }),
      );
      // References are answered by the ONE project that owns `file`; `project` names it so a
      // caller can see when a symbol may also be used from a sibling project.
      return { ...capList(hits, req.cap as number | undefined), project: owner.node.path };
    }
    case 'gotoDefinition': {
      const file = normalizePath(String(req.file));
      const position = checkedPosition(state, file, req.position);
      const owner = ownerOf(state, file);
      const items = (owner.getLanguageService().getDefinitionAtPosition(file, position) ?? []).map(
        (d: { fileName: string; textSpan: { start: number } }) => ({
          file: normalizePath(d.fileName),
          start: d.textSpan.start,
        }),
      );
      return { items, project: owner.node.path };
    }
    case 'renamePreview': {
      const file = normalizePath(String(req.file));
      const position = checkedPosition(state, file, req.position);
      const ts = state.ts as { sys: { readFile(f: string): string | undefined } };
      return buildRenamePreview(
        ownerOf(state, file).getLanguageService(),
        state.ts,
        state.workspaceId,
        file,
        position,
        req.newName as string,
        (p) => ts.sys.readFile(p) ?? '',
      );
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

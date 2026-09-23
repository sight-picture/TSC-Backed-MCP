import { dirname } from 'node:path';
import { buildProjects, projectsSeeing, readConfigWith, type ProjectHost } from '../compiler/project.js';
import { resolveTypeScript } from '../compiler/resolve-typescript.js';
import { NoOwnerError, resolveOwner } from '../core/ownership.js';
import { buildRenamePreview } from '../compiler/edits.js';
import { capList } from '../core/caps.js';
import { collectDiagnostics } from '../compiler/diagnostics.js';
import type { Diagnostic } from '../core/types.js';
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

// The file set is NOT frozen at load: files created or deleted since then must be seen. Re-read
// every project's tsconfig (same paths) and swap the new fileNames/options into the live
// ProjectHosts; their LanguageServices read those on each program sync. A changed reference
// graph is a different shape: that is what the `reload` request is for.
export function refreshProjects(state: WorkerState): ProjectHost[] {
  if (!state.projects) return projects(state); // not built yet: the build itself reads current disk state
  const read = readConfigWith(state.ts);
  for (const p of state.projects) p.refresh(read(p.node.path));
  return state.projects;
}

function resolveIn(ps: ProjectHost[], file: string): ProjectHost {
  const node = resolveOwner(normalizePath(file), ps.map((p) => p.node));
  return ps.find((p) => p.node.path === node.path)!;
}

// Combines every project that can SEE `file` into one findRenameLocations result, while gating
// renameability (getRenameInfo/canRename) by the OWNER only — renameability is a property of the
// identifier, not of which project asked. Presented as a single language-service-shaped object so
// buildRenamePreview's existing merge logic (compiler/edits.ts) needs no change.
function mergedRenameLs(owner: ProjectHost, seeing: ProjectHost[]) {
  const ownerLs = owner.getLanguageService();
  return {
    getRenameInfo: (file: string, position: number, options: unknown) => ownerLs.getRenameInfo(file, position, options),
    findRenameLocations: (
      file: string,
      position: number,
      findInStrings: boolean,
      findInComments: boolean,
      options: unknown,
    ) => {
      const merged: unknown[] = [];
      for (const p of seeing) {
        const locs = p.getLanguageService().findRenameLocations(file, position, findInStrings, findInComments, options);
        if (locs) merged.push(...locs);
      }
      return merged;
    },
  };
}

// Cheap per-file requests: try the current set; only when NO project owns the file (it may have
// been created since load) refresh once and retry.
function ownerOf(state: WorkerState, file: string): ProjectHost {
  try {
    return resolveIn(projects(state), file);
  } catch (e) {
    if (!(e instanceof NoOwnerError)) throw e;
    return resolveIn(refreshProjects(state), file);
  }
}

// The compiler asserts (or answers nonsense) on out-of-range offsets; reject them here with an
// attributable error instead. Bounds come from the OWNER's program source file, not a fresh disk
// read: `getProgram()` synchronizes host data first, so `sf.text` is exactly the snapshot the
// language-service call that follows will index. Amendment A1 (ts.sys.readFile is the one
// BOM-stripped text source) makes the two offset SPACES identical, but only reading through the
// program makes it the same text INSTANT — between an `invalidate` bump and the next sync, disk
// and snapshot can differ. It also costs no extra work: all three call sites already force
// `getProgram()` (projectsSeeing, or the language-service entry point).
// A missing source file means the owner lists `file` as a config root but its getScriptSnapshot
// returned undefined (unreadable/absent). Say so, rather than folding it into `len = 0` where
// `position: 0` silently passes and everything else is rejected against the bogus range [0, 0].
// The wording deliberately avoids the word "position" so the range assertions in
// test/read-tools.test.ts cannot absorb it.
function checkedPosition(owner: ProjectHost, file: string, raw: unknown): number {
  const sf = owner.getProgram().getSourceFile(file) as { text: string } | undefined;
  if (sf === undefined) {
    throw new Error(`cannot read ${file}: project ${owner.node.path} lists it but no source text is available`);
  }
  const len = sf.text.length;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0 || raw > len) {
    throw new Error(`position must be an integer offset in [0, ${len}] for ${file}; got ${String(raw)}`);
  }
  return raw;
}

// Each file is answered by the project that OWNS it; a file no project owns is reported as
// `unchecked` rather than silently treated as clean. Used for BOTH halves of diagnosticsDelta so
// before and after are computed under the same compiler options.
// Yields to the event loop after each file (a large preview's diagnostics pass otherwise runs to
// completion synchronously, starving every other request queued to this workspace's worker).
async function diagnosticsByOwner(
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
      if (e instanceof NoOwnerError) {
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

export async function handle(state: WorkerState, req: WorkerRequest): Promise<unknown> {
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
    case 'reload':
      // Graph-shape change (e.g. a newly referenced project): discard everything; rebuilt lazily.
      state.projects = undefined;
      return { reloaded: true };
    case 'projects':
      // What the workspace resolved to: one entry per file-bearing project (solution roots contribute none).
      return {
        projects: projects(state).map((p) => ({ path: p.node.path, fileCount: p.node.fileNames.length })),
      };
    case 'diagnostics': {
      // Diagnostics of files an apply just wrote (the "after" half of diagnosticsDelta).
      const files = req.fileNames;
      if (!Array.isArray(files)) throw new Error('diagnostics requires fileNames: string[]');
      return await diagnosticsByOwner(state, files.map((x) => normalizePath(String(x))));
    }
    case 'documentSymbols': {
      const file = normalizePath(String(req.file));
      const tree = ownerOf(state, file).getLanguageService().getNavigationTree(file);
      const children = (tree?.childItems ?? []) as {
        text: string;
        kind: string;
        nameSpan?: { start: number };
        spans?: { start: number }[];
      }[];
      const symbols: { name: string; kind: string; start: number }[] = [];
      let importsOmitted = 0;
      for (const child of children) {
        // `alias` is the navigation tree's kind for an import/re-export BINDING, not a
        // declaration of this file. Verified live on TypeScript 5.9.3: `import { x }`,
        // `import x`, `import * as ns`, `import type { T }` and `export { x } from './y'`
        // all report it, each with an empty kindModifiers (so there is no cheap way to tell
        // a re-export from an import here). Drop them and count the drop once, so the
        // answer stays lossless in aggregate without one flag per import.
        if (child.kind === 'alias') {
          importsOmitted++;
          continue;
        }
        // nameSpan is the identifier itself (what find_references/rename take as a position); some
        // items (e.g. `export default`) have none, so fall back to the whole span.
        const span = child.nameSpan ?? child.spans?.[0];
        symbols.push({ name: child.text, kind: child.kind, start: span?.start ?? 0 });
      }
      // Cap AFTER filtering, so `total` is the true count of real declarations and the cap
      // budget is never spent on bindings that were going to be dropped. The invariant a
      // caller can rely on: total + importsOmitted === the file's top-level item count.
      // `symbols` (not `items`) stays the envelope key this tool has always used.
      const { items, ...capped } = capList(symbols, req.cap as number | undefined);
      return { symbols: items, importsOmitted, ...capped };
    }
    case 'findReferences': {
      const file = normalizePath(String(req.file));
      // Owner first, then the position: the bounds come from the owner's program, and a byte
      // range for a file the workspace does not own would be meaningless anyway. This is the
      // resolveIn call that was already here (its result was discarded).
      const all = refreshProjects(state);
      const owner = resolveIn(all, file); // NoOwnerError if no registered project owns `file`
      const position = checkedPosition(owner, file, req.position);
      const seeing = projectsSeeing(all, file);
      // Merge hits from every project that can SEE `file` (Program membership), not just its
      // owner (mirrors the dedup key compiler/edits.ts:86 uses for rename locations).
      const seen = new Map<string, { file: string; start: number; length: number }>();
      for (const p of seeing) {
        const raw = (p.getLanguageService().getReferencesAtPosition(file, position) ?? []) as {
          fileName: string;
          textSpan: { start: number; length: number };
        }[];
        for (const r of raw) {
          const rf = normalizePath(r.fileName);
          const key = `${rf}:${r.textSpan.start}:${r.textSpan.length}`;
          if (!seen.has(key)) seen.set(key, { file: rf, start: r.textSpan.start, length: r.textSpan.length });
        }
      }
      // `projects` lists every project consulted so a caller can see the search actually
      // crossed siblings (was singular `project`: the owner-only search never needed a list).
      return { ...capList([...seen.values()], req.cap as number | undefined), projects: seeing.map((p) => p.node.path) };
    }
    case 'gotoDefinition': {
      const file = normalizePath(String(req.file));
      const owner = ownerOf(state, file); // owner first: checkedPosition takes its bounds from it
      const position = checkedPosition(owner, file, req.position);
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
      const ts = state.ts as { sys: { readFile(f: string): string | undefined } };
      const all = refreshProjects(state);
      const owner = resolveIn(all, file); // owner first: checkedPosition takes its bounds from it
      const position = checkedPosition(owner, file, req.position);
      const seeing = projectsSeeing(all, file);
      return await buildRenamePreview(
        mergedRenameLs(owner, seeing),
        state.ts,
        state.workspaceId,
        file,
        position,
        req.newName as string,
        (p) => ts.sys.readFile(p) ?? '',
        async (files) => (await diagnosticsByOwner(state, files)).diagnostics,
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

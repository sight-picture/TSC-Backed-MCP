import { projectsSeeing } from '../../compiler/project.js';
import { capList } from '../../core/caps.js';
import { normalizePath } from '../../core/paths.js';
import {
  assertOwnerHealthy,
  checkedPosition,
  failedOf,
  healthy,
  ownerOf,
  refreshProjects,
  resolveIn,
  type Handler,
} from '../context.js';

export const NAVIGATION_HANDLERS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  [
    'documentSymbols',
    (state, req) => {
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
    },
  ],
  [
    'findReferences',
    (state, req) => {
      const file = normalizePath(String(req.file));
      // Owner first, then the position: the bounds come from the owner's program, and a byte
      // range for a file the workspace does not own would be meaningless anyway. This is the
      // resolveIn call that was already here (its result was discarded).
      const { projects: all } = refreshProjects(state);
      const owner = resolveIn(all, file); // NoOwnerError if no registered project owns `file`
      assertOwnerHealthy(state, owner);
      const position = checkedPosition(owner, file, req.position);
      const seeing = projectsSeeing(healthy(state, all), file);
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
      const failed = failedOf(state);
      return {
        ...capList([...seen.values()], req.cap as number | undefined),
        projects: seeing.map((p) => p.node.path),
        ...(failed.length > 0 ? { failed } : {}),
      };
    },
  ],
  [
    'gotoDefinition',
    (state, req) => {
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
    },
  ],
]);

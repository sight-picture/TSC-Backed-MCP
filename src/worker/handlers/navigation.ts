import { projectsSeeing } from '../../compiler/project.js';
import { isTypePosition } from '../../compiler/reference-roles.js';
import { capList } from '../../core/caps.js';
import { normalizePath } from '../../core/paths.js';
import { LineIndex, codeIdentifiers, describeSpan } from '../../core/position.js';
import { InvalidArgumentError } from '../../core/request-errors.js';
import { USAGE_DEFAULT_CAP, capHits, type RawHit } from '../../core/results.js';
import {
  assertOwnerHealthy,
  failedOf,
  healthy,
  hitFactory,
  locate,
  ownerOf,
  refreshProjects,
  resolveIn,
  sourceOf,
  type Handler,
} from '../context.js';

export const NAVIGATION_HANDLERS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  [
    'documentSymbols',
    (state, req) => {
      const file = normalizePath(String(req.file));
      const owner = ownerOf(state, file);
      const tree = owner.getLanguageService().getNavigationTree(file);
      const text = sourceOf(owner, file);
      const index = new LineIndex(text);
      const tokens = codeIdentifiers(text);
      const children = (tree?.childItems ?? []) as {
        text: string;
        kind: string;
        nameSpan?: { start: number; length: number };
        spans?: { start: number; length: number }[];
      }[];
      const symbols: { name: string; kind: string; start: number; line: number; text: string; occ?: number }[] = [];
      let importsOmitted = 0;
      for (const child of children) {
        // `alias` is the navigation tree's kind for an import/re-export BINDING (verified on 5.9.3),
        // not a declaration of this file: drop and count it once.
        if (child.kind === 'alias') {
          importsOmitted++;
          continue;
        }
        // nameSpan is the identifier itself; some items (e.g. `export default`) have none.
        const span = child.nameSpan ?? child.spans?.[0];
        const start = span?.start ?? 0;
        if (child.nameSpan) {
          const d = describeSpan(index, tokens, start, child.nameSpan.length);
          symbols.push({ name: child.text, kind: child.kind, start, line: d.line, text: d.text, ...(d.occ > 1 ? { occ: d.occ } : {}) });
        } else {
          symbols.push({ name: child.text, kind: child.kind, start, line: index.positionAt(start).line, text: child.text });
        }
      }
      // Cap AFTER filtering, so `total` is the true count of real declarations.
      const { items, ...capped } = capList(symbols, (req.cap as number | undefined) ?? USAGE_DEFAULT_CAP);
      return { symbols: items, importsOmitted, ...capped };
    },
  ],
  [
    'findReferences',
    (state, req) => {
      const file = normalizePath(String(req.file));
      const { projects: all } = refreshProjects(state);
      const owner = resolveIn(all, file);
      assertOwnerHealthy(state, owner);
      const only = req.only;
      if (only !== undefined && only !== 'writes' && only !== 'type-positions') {
        throw new InvalidArgumentError(`only must be "writes" or "type-positions"; got ${JSON.stringify(only)}`);
      }
      const loc = locate(owner, file, req);
      const seeing = projectsSeeing(healthy(state, all), file);
      const mk = hitFactory();
      const hits: RawHit[] = [];
      for (const p of seeing) {
        const raw = (p.getLanguageService().getReferencesAtPosition(file, loc.position) ?? []) as {
          fileName: string;
          textSpan: { start: number; length: number };
          isWriteAccess?: boolean;
        }[];
        for (const r of raw) {
          if (only === 'writes' && r.isWriteAccess !== true) continue;
          if (only === 'type-positions') {
            const sf = p.getProgram().getSourceFile(r.fileName);
            if (!sf || !isTypePosition(state.ts, sf, r.textSpan.start)) continue;
          }
          hits.push(mk(p, r.fileName, r.textSpan.start, r.textSpan.length, r.isWriteAccess === true));
        }
      }
      const failed = failedOf(state);
      return {
        ...capHits(hits, req.cap as number | undefined),
        at: loc.at,
        ...(loc.occurrences ? { occurrences: loc.occurrences } : {}),
        projects: seeing.map((p) => p.node.path),
        ...(failed.length > 0 ? { failed } : {}),
      };
    },
  ],
  [
    'gotoDefinition',
    (state, req) => {
      const file = normalizePath(String(req.file));
      const owner = ownerOf(state, file);
      const loc = locate(owner, file, req);
      const mk = hitFactory();
      const hits = (owner.getLanguageService().getDefinitionAtPosition(file, loc.position) ?? []).map(
        (d: { fileName: string; textSpan: { start: number; length: number } }) =>
          mk(owner, d.fileName, d.textSpan.start, d.textSpan.length),
      );
      return {
        ...capHits(hits, req.cap as number | undefined),
        at: loc.at,
        ...(loc.occurrences ? { occurrences: loc.occurrences } : {}),
        project: owner.node.path,
      };
    },
  ],
]);

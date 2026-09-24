import { isTypePosition } from '../../compiler/reference-roles.js';
import { capList } from '../../core/caps.js';
import { normalizePath } from '../../core/paths.js';
import { LineIndex, codeIdentifiers, describeSpan, isIdentifierText } from '../../core/position.js';
import { InvalidArgumentError } from '../../core/request-errors.js';
import { USAGE_DEFAULT_CAP } from '../../core/results.js';
import { readerOf, sourceOf, type Handler } from '../context.js';
import { ownerQuery, usageQuery } from './queries.js';

export const NAVIGATION_HANDLERS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  [
    'documentSymbols',
    (state, req) => {
      const file = normalizePath(String(req.file));
      const owner = readerOf(state, file);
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
      const only = req.only;
      if (only !== undefined && only !== 'writes' && only !== 'type-positions') {
        throw new InvalidArgumentError(`only must be "writes" or "type-positions"; got ${JSON.stringify(only)}`);
      }
      return usageQuery(state, req, (p, file, position) => p.getLanguageService().getReferencesAtPosition(file, position) ?? [], {
        keep: (span, _hit, p) => {
          if (only === 'writes') return span.isWriteAccess === true;
          if (only === 'type-positions') {
            const sf = p.getProgram().getSourceFile(span.fileName);
            return !!sf && isTypePosition(state.ts, sf, span.textSpan.start);
          }
          return true;
        },
      });
    },
  ],
  [
    'gotoDefinition',
    (state, req) => ownerQuery(state, req, (owner, file, position) => owner.getLanguageService().getDefinitionAtPosition(file, position) ?? []),
  ],
  [
    'gotoTypeDefinition',
    (state, req) =>
      ownerQuery(state, req, (owner, file, position) => owner.getLanguageService().getTypeDefinitionAtPosition(file, position) ?? []),
  ],
  [
    'findImplementations',
    (state, req) =>
      usageQuery(state, req, (p, file, position) => p.getLanguageService().getImplementationAtPosition(file, position) ?? [], {
        skipSelf: true,
        // an interface also yields contextually-typed expressions (`[new Base()]`): keep declarations only
        keep: (_span, hit) => isIdentifierText(hit.text),
      }),
  ],
]);

import { isTypePosition, nodeAt } from '../../compiler/reference-roles.js';
import { capList } from '../../core/caps.js';
import { normalizePath } from '../../core/paths.js';
import { LineIndex, codeIdentifiers, describeSpan } from '../../core/position.js';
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
      // The navigation tree lists children alphabetically; the tool promises source order, so a
      // capped list is the file's first N declarations.
      symbols.sort((x, y) => x.start - y.start);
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
        // an interface also yields contextually-typed expressions (`[new Base()]`, object literals): keep declarations only
        keep: (span, _hit, p) => {
          const sf = p.getProgram().getSourceFile(span.fileName);
          return !!sf && isDeclarationName(state.ts, sf, span.textSpan.start);
        },
      }),
  ],
]);

/**
 * True when the span starting at `start` is the NAME of a declaration: an identifier, a quoted or
 * numeric member name (`'kebab-name'() {}`, `42() {}`), or a computed name (`[k]() {}`, the span
 * starting at `[` or at the key expression). An expression hit (`[new Base()]`, an object literal)
 * starts at a node that names nothing. Judged on the syntax tree, not the span's text, so a member
 * name that is not identifier-shaped is still a declaration.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function isDeclarationName(ts: any, sf: any, start: number): boolean {
  let node = nodeAt(ts, sf, start);
  for (let up = node; up?.parent; up = up.parent) {
    if (ts.isComputedPropertyName(up.parent) && up.parent.expression.getStart(sf) === start) {
      node = up.parent;
      break;
    }
  }
  return !!node?.parent && ts.getNameOfDeclaration(node.parent) === node;
}

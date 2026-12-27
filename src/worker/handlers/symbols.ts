import type { ProjectHost } from '../../compiler/project.js';
import { nodeAt, symbolAt } from '../../compiler/reference-roles.js';
import { normalizePath } from '../../core/paths.js';
import { capList } from '../../core/caps.js';
import { cutUnits } from '../../core/text.js';
import { enclosingChain, lineAnchor } from '../../core/enclosing.js';
import { InvalidArgumentError, LineOutOfRangeError, NoSymbolError } from '../../core/request-errors.js';
import { USAGE_DEFAULT_CAP, dedupSymbols, type SymbolItem } from '../../core/results.js';
import type { TsChecker, TsCheckerInternal } from '../../compiler/ts-types.js';
import { readFanout, healthy, hitFactory, locate, readerOf, refreshProjects, type Handler } from '../context.js';

// Ask each project for plenty, then dedup/filter/cap once: the compiler's own cap would otherwise
// truncate BEFORE a `kinds` filter and dedup, silently losing valid hits. A project that fills the
// fetch limit may still be hiding matches; that is reported (`fetchLimited`), never swallowed.
const SEARCH_FETCH_LIMIT = 1000;

// The compiler's NavigateToItem.matchKind, best first. An unknown kind ranks after all of these.
const MATCH_RANK: ReadonlyMap<string, number> = new Map([
  ['exact', 0],
  ['prefix', 1],
  ['substring', 2],
  ['camelCase', 3],
]);

// A rendered type or signature is returned in full up to this many UTF-16 units, then cut and marked.
const TYPE_TEXT_MAX = 4000;
// The compiler's own length limit is twice the cut, so its member elision starts beyond the text kept.
const RENDER_MAX = 2 * TYPE_TEXT_MAX;
const boundTypeText = (s: string): string => (s.length > TYPE_TEXT_MAX ? `${cutUnits(s, TYPE_TEXT_MAX)}… (truncated)` : s);

// A raw sighting before dedup: rank fields drive the merged ordering and never reach the agent.
type Found = Omit<SymbolItem, 'line' | 'occ'> & { project: ProjectHost; length: number; rank: number; caseSensitive: boolean };

export const SYMBOLS_HANDLERS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  [
    'symbolInfo',
    (state, req) => {
      const ts = state.ts;
      let file = normalizePath(String(req.file));
      const owner = readerOf(state, file);
      file = owner.sourceFile(file).fileName;
      const loc = locate(owner, file, req);
      const ls = owner.getLanguageService();
      const quick = ls.getQuickInfoAtPosition(file, loc.position);
      if (!quick) throw new NoSymbolError(file, loc.at.line, String(req.text ?? ''));
      const program = owner.getProgram();
      const checker = program.getTypeChecker() as TsChecker & TsCheckerInternal; // the internal writers below
      const sf = program.getSourceFile(file);
      const node = sf ? nodeAt(ts, sf, loc.position) : undefined;
      // `asked` is what the identifier names HERE (an import alias keeps the local name, e.g. `B` for
      // `import { Base as B }` or `Base` for a default import whose target is named "default");
      // `sym` is what it denotes through imports, which every type answer below comes from.
      const asked = node ? checker.getSymbolAtLocation(node) : undefined;
      const sym = node ? symbolAt(ts, checker, node) : undefined;
      // A symbol with ONLY type meaning (interface, type alias) has no value type: getTypeOfSymbolAtLocation
      // answers the error type ("any"). A class has both meanings and keeps the value-side `typeof C`.
      const typeOnly = !!sym && (sym.flags & ts.SymbolFlags.Type) !== 0 && (sym.flags & ts.SymbolFlags.Value) === 0;
      const type =
        sym && typeOnly
          ? checker.getDeclaredTypeOfSymbol(sym)
          : sym && node
            ? checker.getTypeOfSymbolAtLocation(sym, node)
            : node
              ? checker.getTypeAtLocation(node)
              : undefined;
      // `kind` is passed through so a construct signature renders as `new (...): T`, telling "new it"
      // apart from "call it" without an extra field.
      // `writeType`/`writeSignature` are INTERNAL compiler API (absent from typescript.d.ts), used because
      // they take a length limit: the public `NoTruncation` flag prints recursive shapes as `any`. Flags
      // stay undefined so the compiler's defaults apply. TS 5.6 ignores the limit and elides as before.
      const sig = (kind: number): string[] =>
        type
          ? checker.getSignaturesOfType(type, kind).map((s) =>
              boundTypeText(checker.writeSignature(s, undefined, undefined, kind, undefined, RENDER_MAX)),
            )
          : [];
      const calls = sig(ts.SignatureKind.Call);
      // An overloaded function's type prints as `{ (a: string): void; (a: number): void; }`, which only
      // restates `signatures`; it is left empty (and so omitted). A type with properties keeps it.
      const overloadsOnly = !!type && calls.length > 1 && checker.getPropertiesOfType(type).length === 0;
      const defs = ls.getDefinitionAtPosition(file, loc.position) ?? [];
      const mk = hitFactory();
      const first = defs[0];
      // Quick info at a name bound by an import answers `alias`, which says nothing about what the
      // agent is looking at; `type` and `declaredAt` already resolve through the import, so `kind`
      // does too: the definition's own kind (quick info AT the definition if a compiler leaves it empty).
      const kind: string =
        quick.kind === 'alias' && first
          ? first.kind || ls.getQuickInfoAtPosition(first.fileName, first.textSpan.start)?.kind || quick.kind
          : quick.kind;
      // At `export default function main`, the checker names the symbol `default`, a reserved word the
      // agent cannot pass back as `text`; the identifier it addressed is the name. An anonymous default
      // export has no identifier to address and keeps `default`.
      const symbolName: string = asked?.name ?? sym?.name ?? String(req.text ?? '');
      const name = symbolName === 'default' && node && ts.isIdentifier(node) ? node.text : symbolName;
      return {
        at: loc.at,
        ...(loc.occurrences ? { occurrences: loc.occurrences } : {}),
        name,
        kind,
        type: type && !overloadsOnly ? boundTypeText(checker.writeType(type, undefined, undefined, undefined, RENDER_MAX)) : '',
        signatures: calls.length > 0 ? calls : sig(ts.SignatureKind.Construct),
        doc: ts.displayPartsToString(quick.documentation),
        ...(first ? { declaredAt: mk(owner, first.fileName, first.textSpan.start, first.textSpan.length) } : {}),
        project: owner.node.path,
      };
    },
  ],
  [
    'enclosingSymbol',
    (state, req) => {
      let file = normalizePath(String(req.file));
      const owner = readerOf(state, file);
      file = owner.sourceFile(file).fileName;
      const { index, tokens } = owner.sourcePositions(file);
      let offset: number;
      let at: { line: number; character: number };
      if (req.text !== undefined || req.position !== undefined) {
        // with `text` (or an offset): the chain at that token; `locate` refuses both together
        const loc = locate(owner, file, req);
        offset = loc.position;
        at = loc.at;
      } else {
        const line = Number(req.line);
        if (!Number.isInteger(line) || line < 1 || line > index.lineCount) throw new LineOutOfRangeError(line, index.lineCount);
        // without: the chain at the line's first non-whitespace column (a blank line: its end, which
        // still lies inside any declaration that spans the line); leading `export const` etc. are
        // stepped over to the declared name, whose span the navigation tree starts at.
        offset = lineAnchor(index, line, tokens);
        at = index.positionAt(offset);
      }
      const tree = owner.getLanguageService().getNavigationTree(file);
      return { at, chain: enclosingChain(tree, offset, index) };
    },
  ],
  [
    'symbolSearch',
    (state, req) => {
      const query = req.query;
      if (typeof query !== 'string' || query.trim() === '') {
        throw new InvalidArgumentError('`query` is required: the symbol name or prefix to search for');
      }
      // An empty `kinds` list means "no filter", not "match nothing".
      const kindList = Array.isArray(req.kinds) ? (req.kinds as unknown[]).map(String) : [];
      const kinds = kindList.length > 0 ? new Set(kindList) : undefined;
      const includeDeclarations = req.includeDeclarations === true;
      // Excludes both project .d.ts files and "lib" files (anything in node_modules, and the default lib).
      const excludeDeclarations = !includeDeclarations;
      const { projects: all, failed: initial } = refreshProjects(state);
      const read = readFanout(all, initial);
      const batches = new Map<ProjectHost, { found: Found[]; fetchLimited: boolean }>();
      for (const p of healthy(state, all)) {
        const batch = read.attempt(p, () => {
          const items = p.getLanguageService().getNavigateToItems(query, SEARCH_FETCH_LIMIT, undefined, excludeDeclarations, excludeDeclarations) ?? [];
          const found: Found[] = [];
          for (const f of items) {
            if (kinds && !kinds.has(f.kind)) continue;
            found.push({
              project: p,
              name: f.name,
              kind: f.kind,
              ...(f.containerName ? { container: f.containerName } : {}),
              file: normalizePath(f.fileName),
              start: f.textSpan.start,
              length: f.textSpan.length,
              rank: MATCH_RANK.get(f.matchKind) ?? MATCH_RANK.size,
              caseSensitive: f.isCaseSensitive === true,
            });
          }
          return { found, fetchLimited: items.length >= SEARCH_FETCH_LIMIT };
        });
        if (batch.ok) batches.set(p, batch.value);
      }
      // A late renderer failure removes its entire host, including rank and fetch-limit state.
      // Each new projection reselects capped survivors; compiler extraction is never retried.
      for (;;) {
        read.assertAnswered(batches.size);
        const found = [...batches.values()].flatMap(b => b.found);
        found.sort((a, b) => a.rank - b.rank || Number(b.caseSensitive) - Number(a.caseSensitive));
        const capped = capList(dedupSymbols(found), (req.cap as number | undefined) ?? USAGE_DEFAULT_CAP);
        const renderers = new Map<ProjectHost, ReturnType<typeof hitFactory>>();
        const survivors: SymbolItem[] = [];
        let removed = false;
        for (const f of capped.items) {
          const result = read.attempt(f.project, () => {
            let mk = renderers.get(f.project);
            if (!mk) { mk = hitFactory(); renderers.set(f.project, mk); }
            const h = mk(f.project, f.file, f.start, f.length);
            return {
              name: f.name,
              kind: f.kind,
              ...(f.container ? { container: f.container } : {}),
              file: h.file,
              start: h.start,
              line: h.line,
              ...(h.occ ? { occ: h.occ } : {}),
            };
          });
          if (!result.ok) {
            batches.delete(f.project);
            removed = true;
            break;
          }
          survivors.push(result.value);
        }
        if (removed) continue;
        const fetchLimited = [...batches.values()].some(b => b.fetchLimited);
        const failed = read.failed;
        return {
          items: survivors,
          total: capped.total,
          omitted: capped.omitted,
          truncated: capped.truncated || fetchLimited,
          ...(fetchLimited ? { fetchLimited: true as const } : {}),
          ...(failed.length > 0 ? { failed } : {}),
        };
      }
    },
  ],
]);

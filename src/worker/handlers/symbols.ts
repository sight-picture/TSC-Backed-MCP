import type { ProjectHost } from '../../compiler/project.js';
import { nodeAt, symbolAt } from '../../compiler/reference-roles.js';
import { normalizePath } from '../../core/paths.js';
import { capList } from '../../core/caps.js';
import { cutUnits } from '../../core/text.js';
import { enclosingChain, lineAnchor, type NavNode } from '../../core/enclosing.js';
import { InvalidArgumentError, LineOutOfRangeError, NoSymbolError } from '../../core/request-errors.js';
import { USAGE_DEFAULT_CAP, dedupSymbols } from '../../core/results.js';
import { failedOf, healthy, hitFactory, locate, readerOf, refreshProjects, type Handler } from '../context.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ts = any;

export type SymbolItem = { name: string; kind: string; container?: string; file: string; start: number; line: number; occ?: number };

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
      const ts = state.ts as Ts;
      const file = normalizePath(String(req.file));
      const owner = readerOf(state, file);
      const loc = locate(owner, file, req);
      const ls = owner.getLanguageService();
      const quick = ls.getQuickInfoAtPosition(file, loc.position);
      if (!quick) throw new NoSymbolError(file, loc.at.line, String(req.text ?? ''));
      const program = owner.getProgram();
      const checker = program.getTypeChecker();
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
      const sig = (kind: unknown): string[] =>
        type
          ? (checker.getSignaturesOfType(type, kind) as unknown[]).map((s) =>
              boundTypeText(checker.writeSignature(s, undefined, undefined, kind, undefined, RENDER_MAX) as string),
            )
          : [];
      const calls = sig(ts.SignatureKind.Call);
      // An overloaded function's type prints as `{ (a: string): void; (a: number): void; }`, which only
      // restates `signatures`; it is left empty (and so omitted). A type with properties keeps it.
      const overloadsOnly = !!type && calls.length > 1 && (checker.getPropertiesOfType(type) as unknown[]).length === 0;
      const defs = (ls.getDefinitionAtPosition(file, loc.position) ?? []) as { fileName: string; kind?: string; textSpan: { start: number; length: number } }[];
      const mk = hitFactory();
      const first = defs[0];
      // Quick info at a name bound by an import answers `alias`, which says nothing about what the
      // agent is looking at; `type` and `declaredAt` already resolve through the import, so `kind`
      // does too: the definition's own kind (quick info AT the definition if a compiler leaves it empty).
      const kind: string =
        quick.kind === 'alias' && first
          ? first.kind || (ls.getQuickInfoAtPosition(first.fileName, first.textSpan.start)?.kind as string | undefined) || quick.kind
          : quick.kind;
      // At `export default function main`, the checker names the symbol `default`, a reserved word the
      // agent cannot pass back as `text`; the identifier it addressed is the name. An anonymous default
      // export has no identifier to address and keeps `default`.
      const symbolName: string = asked?.name ?? sym?.name ?? String(req.text ?? '');
      const name = symbolName === 'default' && node && ts.isIdentifier(node) ? (node.text as string) : symbolName;
      return {
        at: loc.at,
        ...(loc.occurrences ? { occurrences: loc.occurrences } : {}),
        name,
        kind,
        type: type && !overloadsOnly ? boundTypeText(checker.writeType(type, undefined, undefined, undefined, RENDER_MAX) as string) : '',
        signatures: calls.length > 0 ? calls : sig(ts.SignatureKind.Construct),
        doc: ts.displayPartsToString(quick.documentation) as string,
        ...(first ? { declaredAt: mk(owner, first.fileName, first.textSpan.start, first.textSpan.length) } : {}),
        project: owner.node.path,
      };
    },
  ],
  [
    'enclosingSymbol',
    (state, req) => {
      const file = normalizePath(String(req.file));
      const owner = readerOf(state, file);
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
      const tree = owner.getLanguageService().getNavigationTree(file) as NavNode;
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
      const { projects: all } = refreshProjects(state);
      const mk = hitFactory();
      const found: Found[] = [];
      let fetchLimited = false;
      for (const p of healthy(state, all)) {
        const items = (p.getLanguageService().getNavigateToItems(query, SEARCH_FETCH_LIMIT, undefined, excludeDeclarations, excludeDeclarations) ?? []) as {
          name: string;
          kind: string;
          containerName?: string;
          fileName: string;
          matchKind: string;
          isCaseSensitive: boolean;
          textSpan: { start: number; length: number };
        }[];
        if (items.length >= SEARCH_FETCH_LIMIT) fetchLimited = true;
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
      }
      // Each project ranks only its own hits; rank the merged list (stable: ties keep project order)
      // BEFORE dedup (so the best-ranked sighting of a symbol wins) and cap (so it never cuts an exact
      // match while fuzzy ones survive). Lines/sources are built only for the survivors.
      found.sort((a, b) => a.rank - b.rank || Number(b.caseSensitive) - Number(a.caseSensitive));
      const capped = capList(dedupSymbols(found), (req.cap as number | undefined) ?? USAGE_DEFAULT_CAP);
      const survivors: SymbolItem[] = capped.items.map((f) => {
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
      const failed = failedOf(state);
      return {
        items: survivors,
        total: capped.total,
        omitted: capped.omitted,
        truncated: capped.truncated || fetchLimited,
        ...(fetchLimited ? { fetchLimited: true as const } : {}),
        ...(failed.length > 0 ? { failed } : {}),
      };
    },
  ],
]);

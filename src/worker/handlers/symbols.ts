import { nodeAt } from '../../compiler/reference-roles.js';
import { normalizePath } from '../../core/paths.js';
import { NoSymbolError } from '../../core/request-errors.js';
import { hitFactory, locate, ownerOf, type Handler } from '../context.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ts = any;

export const SYMBOLS_HANDLERS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  [
    'symbolInfo',
    (state, req) => {
      const ts = state.ts as Ts;
      const file = normalizePath(String(req.file));
      const owner = ownerOf(state, file);
      const loc = locate(owner, file, req);
      const ls = owner.getLanguageService();
      const quick = ls.getQuickInfoAtPosition(file, loc.position);
      if (!quick) throw new NoSymbolError(file, loc.at.line, String(req.text ?? ''));
      const program = owner.getProgram();
      const checker = program.getTypeChecker();
      const sf = program.getSourceFile(file);
      const node = sf ? nodeAt(ts, sf, loc.position) : undefined;
      const sym = node ? checker.getSymbolAtLocation(node) : undefined;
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
      const sig = (kind: unknown): string[] =>
        type ? (checker.getSignaturesOfType(type, kind) as unknown[]).map((s) => checker.signatureToString(s)) : [];
      const calls = sig(ts.SignatureKind.Call);
      const defs = (ls.getDefinitionAtPosition(file, loc.position) ?? []) as { fileName: string; textSpan: { start: number; length: number } }[];
      const mk = hitFactory();
      const first = defs[0];
      return {
        at: loc.at,
        ...(loc.occurrences ? { occurrences: loc.occurrences } : {}),
        name: sym?.name ?? String(req.text ?? ''),
        kind: quick.kind as string,
        type: type ? (checker.typeToString(type) as string) : '',
        signatures: calls.length > 0 ? calls : sig(ts.SignatureKind.Construct),
        doc: ts.displayPartsToString(quick.documentation) as string,
        ...(first ? { declaredAt: mk(owner, first.fileName, first.textSpan.start, first.textSpan.length) } : {}),
        project: owner.node.path,
      };
    },
  ],
]);

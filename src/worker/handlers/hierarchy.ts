import { programSource, projectsSeeing, type ProjectHost } from '../../compiler/project.js';
import type { TsCallItem, TsChecker, TsModule, TsNode, TsSpan, TsSymbol, TsTypeDecl } from '../../compiler/ts-types.js';
import { nodeAt, symbolAt } from '../../compiler/reference-roles.js';
import { normalizePath, parentDir, pathKey } from '../../core/paths.js';
import { InvalidArgumentError, NotCallableError, echo } from '../../core/request-errors.js';
import { capHits, pickDirections, type RawHit, type SuperRef } from '../../core/results.js';
import {
  failedOf,
  healthy,
  hitFactory,
  locate,
  refreshProjects,
  resolveReader,
  type Handler,
} from '../context.js';
import { isDeclarationName } from './navigation.js';
import { collect } from './queries.js';

const isTypeDecl = (ts: TsModule, d: TsNode): d is TsTypeDecl => ts.isClassDeclaration(d) || ts.isInterfaceDeclaration(d);

// What has a hierarchy: a class, interface or type alias; a value that can be constructed
// (`const K = class {}`, a `new () => T` binding, nullable or not); or a class-like node itself, since
// an anonymous class has no symbol there.
function hasHierarchy(ts: TsModule, checker: TsChecker, node: TsNode | undefined, sym: TsSymbol | undefined): boolean {
  if (!node) return false;
  if (ts.isClassLike(node)) return true;
  if (!sym) return false;
  if ((sym.flags & (ts.SymbolFlags.Class | ts.SymbolFlags.Interface | ts.SymbolFlags.TypeAlias)) !== 0) return true;
  return checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(sym, node)).getConstructSignatures().length > 0;
}

// Breadth-first over heritage clauses, so results are nearest first and each declaration carries
// its SHORTEST depth. Every class/interface declaration appears ONCE: `seen` is marked on enqueue
// (and seeded with the roots), which also breaks reference cycles. Expressions that do not resolve
// to a class/interface (mixins) are skipped. A nameless declaration (`export default class {}`)
// cannot be reported, but the walk still passes through it so its named ancestors keep true depths.
function walkSupers(ts: TsModule, checker: TsChecker, roots: TsTypeDecl[], seen: Set<TsNode>, out: { decl: TsTypeDecl; rel: 'extends' | 'implements'; depth: number }[]): void {
  let level: TsTypeDecl[] = roots;
  for (let depth = 1; level.length > 0; depth++) {
    const next: TsTypeDecl[] = [];
    for (const decl of level) {
      for (const clause of decl.heritageClauses ?? []) {
        const rel = clause.token === ts.SyntaxKind.ImplementsKeyword ? 'implements' : 'extends';
        for (const typeNode of clause.types) {
          const type = checker.getTypeAtLocation(typeNode);
          for (const d of (type.symbol?.declarations ?? []).filter((x) => isTypeDecl(ts, x))) {
            if (seen.has(d)) continue;
            seen.add(d);
            if (d.name) out.push({ decl: d, rel, depth });
            next.push(d);
          }
        }
      }
    }
    level = next;
  }
}

export const HIERARCHY_HANDLERS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  [
    'typeHierarchy',
    (state, req) => {
      const ts = state.ts;
      let file = normalizePath(String(req.file));
      const { projects: all } = refreshProjects(state);
      const owner = resolveReader(state, all, file);
      file = owner.sourceFile(file).fileName;
      const loc = locate(owner, file, req);
      const program = owner.getProgram();
      const checker = program.getTypeChecker();
      const sf = program.getSourceFile(file);
      const node = sf ? nodeAt(ts, sf, loc.position) : undefined;
      // through imports: at a use site the identifier's own symbol is the import alias, whose only
      // declaration is the import specifier (no roots: empty supers, and the type among its own subs)
      const sym = node ? symbolAt(ts, checker, node) : undefined;
      if (!hasHierarchy(ts, checker, node, sym)) {
        throw new InvalidArgumentError(
          `"${echo(String(req.text ?? ''))}" at ${file}:${loc.at.line} has no type hierarchy: type_hierarchy takes a class, interface, type alias or constructible value. For the implementations of a member or another symbol use find_implementations.`,
        );
      }
      const roots = (sym?.declarations ?? []).filter((d) => isTypeDecl(ts, d));
      const mk = hitFactory();

      // supers: transitive heritage walk, owner-scoped (the answer does not depend on who asks)
      const seen = new Set<TsNode>(roots);
      const found: { decl: TsTypeDecl; rel: 'extends' | 'implements'; depth: number }[] = [];
      walkSupers(ts, checker, roots, seen, found);
      const supers: SuperRef[] = found.map(({ decl, rel, depth }) => {
        const name = decl.name!;
        const start = name.getStart(decl.getSourceFile());
        return {
          ...mk(owner, decl.getSourceFile().fileName, start, name.end - start),
          kind: ts.isClassDeclaration(decl) ? ('class' as const) : ('interface' as const),
          rel,
          depth,
        };
      });

      // subs: everything that derives from / implements it, across every project that sees the file
      const seeing = projectsSeeing(healthy(state, all), file);
      const subHits: RawHit[] = [];
      // The queried type's own name spans: asked from a USAGE site (`extends Multi`) the compiler
      // still lists the type itself among its implementations, and `skipSelf`'s position-inside-span
      // check only catches a query made at the declaration.
      // Resolve roots within each consulted Program: compiler spellings can differ across aliases.
      for (const p of seeing) {
        const projectProgram = p.getProgram();
        const rootNames = roots.filter(d => d.name).flatMap(d => {
          const member = programSource(projectProgram, d.getSourceFile().fileName);
          return member ? [{ key: pathKey(member.fileName), start: d.name!.getStart(d.getSourceFile()) }] : [];
        });
        const member = p.sourceFile(file).fileName;
        const impls = p.getLanguageService().getImplementationAtPosition(member, loc.position) ?? [];
        collect(
          p,
          impls,
          member,
          loc.position,
          mk,
          {
            skipSelf: true,
            keep: (span) => {
              const key = pathKey(span.fileName);
              if (rootNames.some((r) => r.key === key && r.start === span.textSpan.start)) return false;
              const sourceFile = projectProgram.getSourceFile(span.fileName);
              return !!sourceFile && isDeclarationName(state.ts, sourceFile, span.textSpan.start);
            },
          },
          subHits,
        );
      }
      const failed = failedOf(state);
      return {
        at: loc.at,
        ...(loc.occurrences ? { occurrences: loc.occurrences } : {}),
        supers,
        subs: capHits(subHits, req.cap as number | undefined, parentDir(state.tsconfigPath)),
        project: owner.node.path,
        projects: seeing.map((p) => p.node.path),
        ...(failed.length > 0 ? { failed } : {}),
      };
    },
  ],
  [
    'callersCallees',
    (state, req) => {
      const direction = req.direction ?? 'both';
      if (direction !== 'callers' && direction !== 'callees' && direction !== 'both') {
        throw new InvalidArgumentError(`direction must be "callers", "callees" or "both"; got ${JSON.stringify(direction)}`);
      }
      let file = normalizePath(String(req.file));
      const { projects: all } = refreshProjects(state);
      const owner = resolveReader(state, all, file);
      file = owner.sourceFile(file).fileName;
      const loc = locate(owner, file, req);
      const prepared = owner.getLanguageService().prepareCallHierarchy(file, loc.position);
      if (!(Array.isArray(prepared) ? prepared[0] : prepared)) {
        throw new NotCallableError(file, loc.at.line, String(req.text ?? ''));
      }
      const mk = hitFactory();
      // Every item becomes a hit, including ones with no name to chain from (a module-level caller
      // has an empty span; an anonymous function's span is not an identifier): the compiler's `kind`
      // says what it is, so the agent can tell them apart instead of losing them.
      const asHit = (p: ProjectHost, c: TsCallItem, span: TsSpan = c.selectionSpan): RawHit => ({
        ...mk(p, c.file, span.start, span.length),
        ...(c.kind ? { kind: c.kind } : {}),
      });
      // A module-level caller's `from` span is empty at offset 0, so it would report line 1 of the
      // file (usually an import). Anchor it at the first call site instead: a zero-length span there
      // keeps `text` empty (still nothing to chain from) while `line`/`src` show the actual call.
      const callerHit = (p: ProjectHost, c: { from: TsCallItem; fromSpans?: TsSpan[] }): RawHit => {
        const site = c.fromSpans?.[0];
        return c.from.selectionSpan.length === 0 && site ? asHit(p, c.from, { start: site.start, length: 0 }) : asHit(p, c.from);
      };
      // Only the callers side is gathered across projects; callees come from the owner alone.
      const seeing = direction !== 'callees' ? projectsSeeing(healthy(state, all), file) : [owner];
      const callerHits: RawHit[] = [];
      if (direction !== 'callees') {
        for (const p of seeing) {
          const incoming = p.getLanguageService().provideCallHierarchyIncomingCalls(p.sourceFile(file).fileName, loc.position) ?? [];
          for (const c of incoming) callerHits.push(callerHit(p, c));
        }
      }
      const calleeHits: RawHit[] = [];
      if (direction !== 'callers') {
        const outgoing = owner.getLanguageService().provideCallHierarchyOutgoingCalls(file, loc.position) ?? [];
        for (const c of outgoing) calleeHits.push(asHit(owner, c.to));
      }
      const cap = req.cap as number | undefined;
      const rootDir = parentDir(state.tsconfigPath);
      const sides = pickDirections(direction, capHits(callerHits, cap, rootDir), capHits(calleeHits, cap, rootDir));
      const failed = failedOf(state);
      return {
        at: loc.at,
        ...(loc.occurrences ? { occurrences: loc.occurrences } : {}),
        ...sides,
        projects: seeing.map((p) => p.node.path),
        ...(failed.length > 0 ? { failed } : {}),
      };
    },
  ],
]);

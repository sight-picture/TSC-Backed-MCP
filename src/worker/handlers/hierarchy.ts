import { physical, programSource, type ProjectHost } from '../../compiler/project.js';
import type { TsCallItem, TsChecker, TsModule, TsNode, TsProgram, TsSpan, TsSymbol, TsTypeDecl } from '../../compiler/ts-types.js';
import { nodeAt, symbolAt } from '../../compiler/reference-roles.js';
import { normalizePath, parentDir, pathKey } from '../../core/paths.js';
import { InvalidArgumentError, NotCallableError, echo } from '../../core/request-errors.js';
import { capHits, pickDirections, type RawHit, type SuperRef } from '../../core/results.js';
import {
  readFanout,
  healthy,
  hitFactory,
  locate,
  refreshProjects,
  resolveReader,
  strictDiscovery,
  type Handler,
} from '../context.js';
import { isDeclarationName } from './navigation.js';
import { collect } from './queries.js';

const isTypeDecl = (ts: TsModule, d: TsNode): d is TsTypeDecl => ts.isClassLike(d) || ts.isInterfaceDeclaration(d);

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

// Values and their class-expression types have different symbols. Only accepted constructible
// values use the value-side type; structural aliases retain their existing LS fallback.
function hierarchyRoots(ts: TsModule, checker: TsChecker, node: TsNode, sym: TsSymbol | undefined): TsTypeDecl[] {
  if (isTypeDecl(ts, node)) return [node];
  const declared = (sym?.declarations ?? []).filter(d => isTypeDecl(ts, d));
  if (declared.length || !sym) return declared;
  const type = checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(sym, node));
  return type.getConstructSignatures().length ? (type.symbol?.declarations ?? []).filter(d => isTypeDecl(ts, d)) : [];
}

// Shared semantic edge resolver: expressions, generics and imports use compiler identity rather
// than heritage text. Unresolved/mixin expressions without a class-like declaration add no edge.
function heritage(ts: TsModule, checker: TsChecker, decl: TsTypeDecl): { decl: TsTypeDecl; rel: 'extends' | 'implements' }[] {
  return (decl.heritageClauses ?? []).flatMap(clause => clause.types.flatMap(typeNode => {
    const rel = clause.token === ts.SyntaxKind.ImplementsKeyword ? 'implements' as const : 'extends' as const;
    return (checker.getTypeAtLocation(typeNode).symbol?.declarations ?? [])
      .filter(d => isTypeDecl(ts, d)).map(d => ({ decl: d, rel }));
  }));
}

// Physical paths and offsets identify declarations across Programs without consulting a sibling.
function declarationKey(): (decl: TsTypeDecl) => string {
  const files = new Map<string, string>();
  return decl => {
    const sf = decl.getSourceFile();
    const file = pathKey(sf.fileName);
    let canonical = files.get(file);
    if (!canonical) {
      canonical = pathKey(physical(sf.fileName) ?? sf.fileName);
      files.set(file, canonical);
    }
    return canonical + ':' + decl.getStart(sf);
  };
}

// Breadth-first gives shortest depth, nearest first, including through unnamed ancestors.
function walkSupers(ts: TsModule, checker: TsChecker, roots: TsTypeDecl[], key: (decl: TsTypeDecl) => string): { decl: TsTypeDecl; rel: 'extends' | 'implements'; depth: number }[] {
  const seen = new Set(roots.map(key));
  const out: { decl: TsTypeDecl; rel: 'extends' | 'implements'; depth: number }[] = [];
  let level = roots;
  for (let depth = 1; level.length > 0; depth++) {
    const next: TsTypeDecl[] = [];
    for (const decl of level) for (const edge of heritage(ts, checker, decl)) {
      const id = key(edge.decl);
      if (seen.has(id)) continue;
      seen.add(id);
      if (edge.decl.name) out.push({ ...edge, depth });
      next.push(edge.decl);
    }
    level = next;
  }
  return out;
}

// A bound class expression has one semantic identity even when it also has an internal name.
// Prefer its binding for returned subtype hits. Unbound anonymous classes retain whole-node spans.
function subtypeAnchor(ts: TsModule, checker: TsChecker, decl: TsTypeDecl): TsNode {
  if (ts.isClassLike(decl)) {
    let container = decl.parent;
    while (container?.parent) {
      const binding = ts.getNameOfDeclaration(container);
      if (binding) {
        if (checker.getTypeAtLocation(binding).symbol?.declarations?.includes(decl)) return binding;
        break;
      }
      // Parentheses, non-null assertions and other expression wrappers can retain class identity.
      if (!checker.getTypeAtLocation(container).symbol?.declarations?.includes(decl)) break;
      container = container.parent;
    }
  }
  return decl.name ?? decl;
}

// LS implementations omit descendants reached through a class-value binding and cannot answer raw
// anonymous nodes. Complete the recorded transitive heritage relation directly in each Program.
function descendants(ts: TsModule, program: TsProgram, roots: TsTypeDecl[], key: (decl: TsTypeDecl) => string): TsTypeDecl[] {
  const checker = program.getTypeChecker();
  const children = new Map<string, TsTypeDecl[]>();
  const rootKeys = new Set<string>();
  for (const root of roots) {
    const source = programSource(program, root.getSourceFile().fileName);
    if (!source) continue;
    let local = nodeAt(ts, source, root.getStart(root.getSourceFile()));
    while (local && !isTypeDecl(ts, local)) local = local.parent;
    if (local && isTypeDecl(ts, local)) rootKeys.add(key(local));
  }
  const visit = (node: TsNode): void => {
    if (isTypeDecl(ts, node)) for (const edge of heritage(ts, checker, node)) {
      const id = key(edge.decl);
      const list = children.get(id);
      if (list) list.push(node);
      else children.set(id, [node]);
    }
    ts.forEachChild(node, visit);
  };
  for (const sf of program.getSourceFiles()) visit(sf);
  const seen = new Set(rootKeys);
  const queue = [...rootKeys];
  const out: TsTypeDecl[] = [];
  for (let i = 0; i < queue.length; i++) for (const decl of children.get(queue[i]!) ?? []) {
    const id = key(decl);
    if (seen.has(id)) continue;
    seen.add(id);
    queue.push(id);
    out.push(decl);
  }
  return out;
}

export const HIERARCHY_HANDLERS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  [
    'typeHierarchy',
    (state, req) => {
      const ts = state.ts;
      let file = normalizePath(String(req.file));
      const { projects: all, failed: initial } = refreshProjects(state);
      const read = readFanout(all, initial);
      const owner = resolveReader(state, all, file, read.discover);
      file = owner.sourceFile(file).fileName;
      const loc = locate(owner, file, req);
      const program = owner.getProgram();
      const checker = program.getTypeChecker();
      const sf = program.getSourceFile(file);
      const node = sf ? nodeAt(ts, sf, loc.position) : undefined;
      // Resolve import aliases before recovering the semantic heritage roots.
      const sym = node ? symbolAt(ts, checker, node) : undefined;
      if (!hasHierarchy(ts, checker, node, sym)) {
        throw new InvalidArgumentError(
          `"${echo(String(req.text ?? ''))}" at ${file}:${loc.at.line} has no type hierarchy: type_hierarchy takes a class, interface, type alias or constructible value. For the implementations of a member or another symbol use find_implementations.`,
        );
      }
      const roots = hierarchyRoots(ts, checker, node!, sym);
      const mk = hitFactory();

      // supers: transitive heritage walk, owner-scoped (the answer does not depend on who asks)
      const found = walkSupers(ts, checker, roots, declarationKey());
      const supers: SuperRef[] = found.map(({ decl, rel, depth }) => {
        const name = decl.name!;
        const start = name.getStart(decl.getSourceFile());
        return {
          ...mk(owner, decl.getSourceFile().fileName, start, name.end - start),
          kind: ts.isClassLike(decl) ? ('class' as const) : ('interface' as const),
          rel,
          depth,
        };
      });

      // subs: everything that derives from / implements it, across every project that sees the file
      const subHits: RawHit[] = [];
      const completed: ProjectHost[] = [];
      const emitted = new Set<string>();
      for (const p of read.seeing(healthy(state, all), file)) {
        const batch = read.attempt(p, () => {
          const local: { id?: string; hit: RawHit }[] = [];
          const mk = hitFactory();
          const subKey = declarationKey();
          const projectProgram = p.getProgram();
          const projectChecker = projectProgram.getTypeChecker();
          if (roots.length) {
            for (const decl of descendants(ts, projectProgram, roots, subKey)) {
              const id = subKey(decl);
              const anchor = subtypeAnchor(ts, projectChecker, decl);
              const source = decl.getSourceFile();
              const start = anchor.getStart(source);
              local.push({ id, hit: { ...mk(p, source.fileName, start, anchor.end - start), kind: ts.isClassLike(decl) ? 'class' : 'interface' } });
            }
          } else {
            // Accepted structural aliases and rootless constructor signatures retain LS semantics.
            const member = p.sourceFile(file).fileName;
            const hits: RawHit[] = [];
            collect(p, p.getLanguageService().getImplementationAtPosition(member, loc.position) ?? [], member, loc.position, mk, {
              skipSelf: true,
              keep: span => {
                const source = projectProgram.getSourceFile(span.fileName);
                if (!source) return false;
                const target = nodeAt(ts, source, span.textSpan.start);
                const direct = target ? projectChecker.getSymbolAtLocation(target) : undefined;
                if (direct && (direct.flags & ts.SymbolFlags.Alias) !== 0) return false;
                return !!target && (isTypeDecl(ts, target) || isDeclarationName(ts, source, span.textSpan.start));
              },
            }, hits);
            for (const hit of hits) local.push({ hit });
          }
          return local;
        });
        if (!batch.ok) continue;
        completed.push(p);
        for (const { id, hit } of batch.value) {
          if (id !== undefined && emitted.has(id)) continue;
          if (id !== undefined) emitted.add(id);
          subHits.push(hit);
        }
      }
      read.assertAnswered(completed.length);
      const failed = read.failed;
      return {
        at: loc.at,
        ...(loc.occurrences ? { occurrences: loc.occurrences } : {}),
        supers,
        subs: capHits(subHits, req.cap as number | undefined, parentDir(state.tsconfigPath)),
        project: owner.node.path,
        projects: completed.map((p) => p.node.path),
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
      const { projects: all, failed: initial } = refreshProjects(state);
      const read = readFanout(all, initial);
      const owner = resolveReader(state, all, file, direction === 'callees' ? strictDiscovery : read.discover);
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
      const asHit = (mk: ReturnType<typeof hitFactory>, p: ProjectHost, c: TsCallItem, span: TsSpan = c.selectionSpan): RawHit => ({
        ...mk(p, c.file, span.start, span.length),
        ...(c.kind ? { kind: c.kind } : {}),
      });
      // A module-level caller's `from` span is empty at offset 0, so it would report line 1 of the
      // file (usually an import). Anchor it at the first call site instead: a zero-length span there
      // keeps `text` empty (still nothing to chain from) while `line`/`src` show the actual call.
      const callerHit = (mk: ReturnType<typeof hitFactory>, p: ProjectHost, c: { from: TsCallItem; fromSpans?: TsSpan[] }): RawHit => {
        const site = c.fromSpans?.[0];
        return c.from.selectionSpan.length === 0 && site ? asHit(mk, p, c.from, { start: site.start, length: 0 }) : asHit(mk, p, c.from);
      };
      // Only the callers side is gathered across projects; callees come from the owner alone.
      const completed: ProjectHost[] = direction === 'callees' ? [owner] : [];
      const callerHits: RawHit[] = [];
      if (direction !== 'callees') {
        for (const p of read.seeing(healthy(state, all), file)) {
          const batch = read.attempt(p, () => {
            const mk = hitFactory();
            const incoming = p.getLanguageService().provideCallHierarchyIncomingCalls(p.sourceFile(file).fileName, loc.position) ?? [];
            return incoming.map(c => callerHit(mk, p, c));
          });
          if (!batch.ok) continue;
          completed.push(p);
          for (const hit of batch.value) callerHits.push(hit);
        }
        read.assertAnswered(completed.length);
      }
      const calleeHits: RawHit[] = [];
      if (direction !== 'callers') {
        const outgoing = owner.getLanguageService().provideCallHierarchyOutgoingCalls(file, loc.position) ?? [];
        for (const c of outgoing) calleeHits.push(asHit(mk, owner, c.to));
      }
      const cap = req.cap as number | undefined;
      const rootDir = parentDir(state.tsconfigPath);
      const sides = pickDirections(direction, capHits(callerHits, cap, rootDir), capHits(calleeHits, cap, rootDir));
      const failed = read.failed;
      return {
        at: loc.at,
        ...(loc.occurrences ? { occurrences: loc.occurrences } : {}),
        ...sides,
        projects: completed.map((p) => p.node.path),
        ...(failed.length > 0 ? { failed } : {}),
      };
    },
  ],
]);

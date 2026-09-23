import { projectsSeeing } from '../../compiler/project.js';
import { nodeAt } from '../../compiler/reference-roles.js';
import { normalizePath } from '../../core/paths.js';
import { isIdentifierText } from '../../core/position.js';
import { capHits, type RawHit } from '../../core/results.js';
import {
  assertOwnerHealthy,
  failedOf,
  healthy,
  hitFactory,
  locate,
  refreshProjects,
  resolveIn,
  type Handler,
} from '../context.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ts = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

export type SuperRef = RawHit & { kind: 'class' | 'interface'; rel: 'extends' | 'implements'; depth: number };

const isTypeDecl = (ts: Ts, d: Node): boolean => ts.isClassDeclaration(d) || ts.isInterfaceDeclaration(d);

// Depth-first over heritage clauses: every class/interface declaration reached appears ONCE
// (`seen` also breaks reference cycles), nearest ancestors before their own ancestors' siblings.
// Expressions that do not resolve to a named class/interface (mixins) are skipped.
function walkSupers(ts: Ts, checker: Node, decl: Node, depth: number, seen: Set<Node>, out: { decl: Node; rel: 'extends' | 'implements'; depth: number }[]): void {
  for (const clause of decl.heritageClauses ?? []) {
    const rel = clause.token === ts.SyntaxKind.ImplementsKeyword ? 'implements' : 'extends';
    for (const typeNode of clause.types) {
      const type = checker.getTypeAtLocation(typeNode);
      for (const d of (type.symbol?.declarations ?? []).filter((x: Node) => isTypeDecl(ts, x))) {
        if (seen.has(d)) continue;
        seen.add(d);
        out.push({ decl: d, rel, depth });
        walkSupers(ts, checker, d, depth + 1, seen, out);
      }
    }
  }
}

export const HIERARCHY_HANDLERS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  [
    'typeHierarchy',
    (state, req) => {
      const ts = state.ts as Ts;
      const file = normalizePath(String(req.file));
      const { projects: all } = refreshProjects(state);
      const owner = resolveIn(all, file);
      assertOwnerHealthy(state, owner);
      const loc = locate(owner, file, req);
      const program = owner.getProgram();
      const checker = program.getTypeChecker();
      const sf = program.getSourceFile(file);
      const node = sf ? nodeAt(ts, sf, loc.position) : undefined;
      const sym = node ? checker.getSymbolAtLocation(node) : undefined;
      const roots = ((sym?.declarations ?? []) as Node[]).filter((d) => isTypeDecl(ts, d));
      const mk = hitFactory();

      // supers: transitive heritage walk, owner-scoped (the answer does not depend on who asks)
      const seen = new Set<Node>(roots);
      const found: { decl: Node; rel: 'extends' | 'implements'; depth: number }[] = [];
      for (const r of roots) walkSupers(ts, checker, r, 1, seen, found);
      const supers: SuperRef[] = found.map(({ decl, rel, depth }) => {
        const name = decl.name;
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
      for (const p of seeing) {
        const impls = (p.getLanguageService().getImplementationAtPosition(file, loc.position) ?? []) as {
          fileName: string;
          textSpan: { start: number; length: number };
          kind?: string;
        }[];
        for (const i of impls) {
          const self =
            normalizePath(i.fileName) === file && loc.position >= i.textSpan.start && loc.position <= i.textSpan.start + i.textSpan.length;
          if (self) continue;
          const hit = { ...mk(p, i.fileName, i.textSpan.start, i.textSpan.length), ...(i.kind ? { kind: i.kind } : {}) };
          if (isIdentifierText(hit.text)) subHits.push(hit);
        }
      }
      const failed = failedOf(state);
      return {
        at: loc.at,
        ...(loc.occurrences ? { occurrences: loc.occurrences } : {}),
        supers,
        subs: capHits(subHits, req.cap as number | undefined),
        project: owner.node.path,
        projects: seeing.map((p) => p.node.path),
        ...(failed.length > 0 ? { failed } : {}),
      };
    },
  ],
]);

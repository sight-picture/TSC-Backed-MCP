// Syntactic role of a reference. Works on the dynamically loaded compiler instance passed in (`ts`),
// never an import (decision 3), and uses the instance's own predicates, so no numeric SyntaxKind.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ts = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/** The deepest AST node containing `pos`. (`ts.forEachChild` stops when its callback returns a truthy value: keep the callback body braced.) */
export function nodeAt(ts: Ts, sf: Node, pos: number): Node | undefined {
  let found: Node | undefined;
  const visit = (n: Node): void => {
    if (pos >= n.getStart(sf) && pos < n.end) {
      found = n;
      ts.forEachChild(n, visit);
    }
  };
  ts.forEachChild(sf, visit);
  return found;
}

/**
 * The symbol an identifier denotes, seen THROUGH imports. `getSymbolAtLocation` answers the import
 * ALIAS for any identifier bound by an import (`import { Shape }` makes every later `Shape` the alias),
 * whose declarations are the import specifier and whose value type is the error type "any". Symbol-
 * property answers (type, heritage) belong to the aliased declaration. An alias the compiler cannot
 * resolve (missing module) comes back as the compiler's declaration-less "unknown" symbol: keep the
 * alias itself then, so the answer degrades to the import rather than to a symbol named "unknown".
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function symbolAt(ts: Ts, checker: any, node: Node): any {
  const sym = checker.getSymbolAtLocation(node);
  if (!sym || (sym.flags & ts.SymbolFlags.Alias) === 0) return sym;
  const target = checker.getAliasedSymbol(sym);
  return target && (target.declarations?.length ?? 0) > 0 ? target : sym;
}

/**
 * True when the identifier at `start` is a type USAGE: a type annotation (parameter, return,
 * property, variable), heritage (`extends` / `implements`), a type argument, a `new` expression, or
 * an `as` / `satisfies` target. Declarations, value uses, import specifiers, `typeof` queries and
 * property accesses are not (closed list; see the S1 design spec).
 */
export function isTypePosition(ts: Ts, sf: Node, start: number): boolean {
  let cur = nodeAt(ts, sf, start);
  if (!cur || !ts.isIdentifier(cur)) return false;
  // climb to the whole name: `ns.Base` as a QualifiedName (type position) or as a PropertyAccessExpression (`new ns.Base()`, `extends ns.Base`)
  for (;;) {
    const p = cur.parent;
    if (p && ts.isQualifiedName(p) && p.right === cur) cur = p;
    else if (p && ts.isPropertyAccessExpression(p) && p.name === cur) cur = p;
    else break;
  }
  const p = cur.parent;
  if (!p) return false;
  // ExpressionWithTypeArguments is a type usage only as a heritage-clause element (`extends X` / `implements X`);
  // elsewhere it is an instantiation expression (`Base<string>`), a value use.
  if (ts.isExpressionWithTypeArguments(p)) return p.parent !== undefined && ts.isHeritageClause(p.parent);
  return ts.isTypeReferenceNode(p) || (ts.isNewExpression(p) && p.expression === cur);
}

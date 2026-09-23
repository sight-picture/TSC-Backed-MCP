// Pure: given a `ts.SyntaxKind`-shaped object, return a function from kind value to its CANONICAL
// name. The enum aliases several values (`EqualsToken` shares its value with `FirstAssignment`,
// `BreakKeyword` with `FirstKeyword`), and a plain reverse lookup returns whichever alias was
// declared last. Markers (`First*` / `Last*`) are only a fallback.

export type KindNamer = (kind: number) => string;

export function buildKindNamer(syntaxKind: Record<string, unknown>): KindNamer {
  const canonical = new Map<number, string>();
  const marker = new Map<number, string>();
  for (const [name, value] of Object.entries(syntaxKind)) {
    if (typeof value !== 'number') continue; // skips the enum's reverse (number → name) entries
    const target = /^(First|Last)/.test(name) ? marker : canonical;
    if (!target.has(value)) target.set(value, name);
  }
  return (kind) => canonical.get(kind) ?? marker.get(kind) ?? `Unknown(${kind})`;
}

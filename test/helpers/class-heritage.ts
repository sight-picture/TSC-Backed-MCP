// True when the reference at `start` sits in a CLASS heritage clause (`class X extends <ref>` or
// `class X implements A, <ref>`) at type-argument depth 0 — the uses find_implementations must report.
// A `<T extends ref>` constraint is at depth > 0 and is not heritage.
export function inClassHeritage(text: string, start: number): boolean {
  const before = text.slice(Math.max(0, start - 2000), start);
  const stmt = before.slice(Math.max(before.lastIndexOf('{'), before.lastIndexOf('}'), before.lastIndexOf(';')) + 1);
  const cls = stmt.search(/\bclass\b/);
  if (cls < 0) return false;
  let depth = 0;
  let heritage = false;
  for (const m of stmt.slice(cls).matchAll(/[<>]|\b(?:extends|implements)\b/g)) {
    if (m[0] === '<') depth++;
    else if (m[0] === '>') depth = Math.max(0, depth - 1);
    else if (depth === 0) heritage = true;
  }
  return heritage && depth === 0;
}

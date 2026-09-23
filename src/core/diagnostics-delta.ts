import type { Diagnostic } from './types.js';

// Identity is code + message + file, POSITION-INSENSITIVE. An edit shifts every
// downstream offset, so a position-sensitive key would report the whole file as
// new and make apply_with_verify revert almost everything.
function key(x: Diagnostic): string {
  return JSON.stringify([x.file, x.code, x.message]);
}

function occurrences(xs: Diagnostic[]): Map<string, Diagnostic[]> {
  const m = new Map<string, Diagnostic[]>();
  for (const x of xs) {
    const k = key(x);
    const cur = m.get(k);
    if (cur) cur.push(x);
    else m.set(k, [x]);
  }
  return m;
}

// HOW MANY instances changed stays position-insensitive (see `key`); WHICH
// instances get reported is start-aware. Prefer occurrences whose offset has no
// counterpart on the other side — those are the ones that genuinely appeared or
// disappeared — then fall back to the remainder. Every entry is a distinct real
// occurrence, so a client can jump to `start` and land on a diagnostic that is
// actually new/gone rather than on the first occurrence repeated k times.
function surplus(mine: Diagnostic[], theirs: Diagnostic[]): Diagnostic[] {
  const k = mine.length - theirs.length;
  if (k <= 0) return [];
  const otherStarts = new Set(theirs.map((d) => d.start));
  return [
    ...mine.filter((d) => !otherStarts.has(d.start)),
    ...mine.filter((d) => otherStarts.has(d.start)),
  ].slice(0, k);
}

export function diagnosticsDelta(
  before: Diagnostic[],
  after: Diagnostic[],
): { added: Diagnostic[]; removed: Diagnostic[] } {
  const b = occurrences(before);
  const a = occurrences(after);
  const added: Diagnostic[] = [];
  const removed: Diagnostic[] = [];

  for (const [k, av] of a) added.push(...surplus(av, b.get(k) ?? []));
  for (const [k, bv] of b) removed.push(...surplus(bv, a.get(k) ?? []));
  return { added, removed };
}

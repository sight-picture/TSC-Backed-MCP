import type { TextChange } from './types.js';

export class OverlappingChangeError extends Error {
  constructor(a: TextChange, b: TextChange) {
    super(
      `Overlapping text changes: [${a.span.start},${a.span.start + a.span.length}) and ` +
        `[${b.span.start},${b.span.start + b.span.length})`,
    );
    this.name = 'OverlappingChangeError';
  }
}

/** A text change with a non-integer or out-of-range span, or a non-string `newText`. */
export class InvalidChangeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidChangeError';
  }
}

export function applyChanges(source: string, changes: TextChange[]): string {
  if (changes.length === 0) return source;

  for (const c of changes) {
    // Guard the numeric domain before the range check: every comparison against NaN is
    // false, so a NaN (or fractional) offset would pass the range arm below, survive the
    // sort, and reach `slice`, which truncates instead of failing — a silently corrupted
    // result. `Number.isInteger` rejects NaN, ±Infinity and fractions in one predicate.
    if (!Number.isInteger(c.span.start)) {
      throw new InvalidChangeError(`Change span start must be an integer, received ${c.span.start}`);
    }
    if (!Number.isInteger(c.span.length)) {
      throw new InvalidChangeError(`Change span length must be an integer, received ${c.span.length}`);
    }
    // TextChange crosses the worker IPC boundary, so `newText` is not compiler-guaranteed
    // by the time it reaches here; `+` would coerce a non-string instead of failing.
    if (typeof c.newText !== 'string') {
      throw new InvalidChangeError(`Change newText must be a string, received ${typeof c.newText}`);
    }
    if (c.span.start < 0 || c.span.length < 0 || c.span.start + c.span.length > source.length) {
      throw new InvalidChangeError(
        `Change span [${c.span.start},${c.span.start + c.span.length}) out of range for source length ${source.length}`,
      );
    }
  }

  // Ascending by start; zero-length sorts before a real span at the same start
  // so an insertion at that start is not seen as inside it. Index carried so
  // equal keys keep a deterministic order.
  const ascending = changes
    .map((c, i) => ({ c, i }))
    .sort(
      (x, y) =>
        x.c.span.start - y.c.span.start ||
        Number(x.c.span.length > 0) - Number(y.c.span.length > 0) ||
        x.i - y.i,
    );

  // Overlap sweep. Running max end is tracked over real (length > 0) spans only,
  // so a zero-length insertion between two real spans cannot hide their overlap.
  // Any change (real or insertion) overlaps iff it starts strictly before the furthest
  // end of an earlier real span; touching a boundary (start === maxEnd, or an insertion
  // at a real span's start, which sorts first) stays legal.
  let maxEnd = -Infinity;
  let maxEndChange: TextChange | undefined;
  for (const { c } of ascending) {
    const { start, length } = c.span;
    if (start < maxEnd) throw new OverlappingChangeError(maxEndChange!, c);
    if (length > 0 && start + length > maxEnd) {
      maxEnd = start + length;
      maxEndChange = c;
    }
  }

  // Splice back-to-front, the exact reverse of the sweep order, so a real span
  // at a shared start is applied before the zero-length insertion at that start.
  let out = source;
  for (let k = ascending.length - 1; k >= 0; k--) {
    const c = ascending[k]!.c;
    out = out.slice(0, c.span.start) + c.newText + out.slice(c.span.start + c.span.length);
  }
  return out;
}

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

export function applyChanges(source: string, changes: TextChange[]): string {
  if (changes.length === 0) return source;

  for (const c of changes) {
    if (c.span.start < 0 || c.span.length < 0 || c.span.start + c.span.length > source.length) {
      throw new Error(
        `Change span [${c.span.start},${c.span.start + c.span.length}) out of range for source length ${source.length}`,
      );
    }
  }

  // Index carried so equal spans keep a deterministic order.
  const ordered = changes
    .map((c, i) => ({ c, i }))
    .sort((x, y) => y.c.span.start - x.c.span.start || y.i - x.i);

  // Overlap sweep, ascending by start. Running max end is tracked over real
  // (length > 0) spans only, so a zero-length insertion between two real spans
  // cannot hide their overlap. Insertions exactly at a real span's start or end
  // boundary stay legal (strict comparison). Zero-length sorts before a real span
  // at the same start so an insertion at that start is not seen as inside it.
  const ascending = [...ordered].sort(
    (x, y) =>
      x.c.span.start - y.c.span.start ||
      Number(x.c.span.length > 0) - Number(y.c.span.length > 0) ||
      x.i - y.i,
  );
  let maxEnd = -Infinity;
  let maxEndChange: TextChange | undefined;
  for (const { c } of ascending) {
    const { start, length } = c.span;
    const overlaps = length > 0 ? start < maxEnd : maxEnd > start;
    if (overlaps) throw new OverlappingChangeError(maxEndChange!, c);
    if (length > 0 && start + length > maxEnd) {
      maxEnd = start + length;
      maxEndChange = c;
    }
  }

  // Splice back-to-front so earlier offsets stay valid.
  let out = source;
  for (const { c } of ordered) {
    out = out.slice(0, c.span.start) + c.newText + out.slice(c.span.start + c.span.length);
  }
  return out;
}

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
    if (c.span.start < 0 || c.span.start + c.span.length > source.length) {
      throw new Error(
        `Change span [${c.span.start},${c.span.start + c.span.length}) out of range for source length ${source.length}`,
      );
    }
  }

  // Index carried so equal spans keep a deterministic order.
  const ordered = changes
    .map((c, i) => ({ c, i }))
    .sort((x, y) => y.c.span.start - x.c.span.start || y.i - x.i);

  for (let k = 0; k < ordered.length - 1; k++) {
    const later = ordered[k]!.c;
    const earlier = ordered[k + 1]!.c;
    const earlierEnd = earlier.span.start + earlier.span.length;
    // Zero-length insertions may share a boundary; real spans may not cross it.
    if (earlierEnd > later.span.start && !(earlier.span.length === 0 || later.span.length === 0)) {
      throw new OverlappingChangeError(earlier, later);
    }
  }

  // Splice back-to-front so earlier offsets stay valid.
  let out = source;
  for (const { c } of ordered) {
    out = out.slice(0, c.span.start) + c.newText + out.slice(c.span.start + c.span.length);
  }
  return out;
}

// Bounding text to a number of UTF-16 units. Both cuts give up one unit rather than separate a
// surrogate pair: half a pair is not valid text on the wire.

/** The first `max` UTF-16 units of `s`, one fewer when the cut would separate a surrogate pair. */
export function cutUnits(s: string, max: number): string {
  if (s.length <= max) return s;
  const last = s.charCodeAt(max - 1);
  return s.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}

/** The last `max` UTF-16 units of `s`, one fewer when the cut would separate a surrogate pair. */
export function tailUnits(s: string, max: number): string {
  if (s.length <= max) return s;
  const start = s.length - max;
  const first = s.charCodeAt(start);
  return s.slice(first >= 0xdc00 && first <= 0xdfff ? start + 1 : start);
}

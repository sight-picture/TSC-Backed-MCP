export const DEFAULT_CAP = 500;

export function capList<T>(
  items: T[],
  cap: number = DEFAULT_CAP,
): { items: T[]; total: number; truncated: boolean } {
  if (!Number.isInteger(cap) || cap < 1) throw new Error('cap must be a positive integer');
  const total = items.length;
  if (total <= cap) return { items, total, truncated: false };
  return { items: items.slice(0, cap), total, truncated: true };
}

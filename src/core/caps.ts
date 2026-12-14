import { InvalidArgumentError } from './request-errors.js';

export const DEFAULT_CAP = 500;

// Largest values an agent may ask for (tools/call refuses more). There is no paging, so each bounds
// what one answer can carry: hits or files listed, syntax-tree nodes, diff characters.
export const MAX_CAP = 500;
export const MAX_NODE_CAP = 1000;
export const MAX_DIFF_LIMIT = 100_000;

/**
 * The capped-list envelope. `items` is ALWAYS a fresh array owned by the caller of
 * `capList` — never the input array — so whether a result aliases its input no longer
 * depends on the data. `cap` is the *effective* cap (after the `DEFAULT_CAP` default
 * applies) and `omitted` is how many items were dropped, so a truncated response says
 * both how many hits were lost and what limit produced the loss.
 */
export type CappedList<T> = {
  items: T[];
  total: number;
  truncated: boolean;
  cap: number;
  omitted: number;
};

export function capList<T>(items: T[], cap: number = DEFAULT_CAP): CappedList<T> {
  if (!Number.isInteger(cap) || cap < 1) throw new InvalidArgumentError('cap must be a positive integer');
  const total = items.length;
  if (total <= cap) return { items: items.slice(), total, truncated: false, cap, omitted: 0 };
  return { items: items.slice(0, cap), total, truncated: true, cap, omitted: total - cap };
}

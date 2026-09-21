import { describe, expect, it } from 'vitest';
import { DEFAULT_CAP, capList } from '../src/core/caps.js';

describe('capList', () => {
  it('passes a list shorter than the cap through untouched', () => {
    expect(capList([1, 2, 3], 5)).toEqual({ items: [1, 2, 3], total: 3, truncated: false });
  });

  it('does not truncate at exactly the cap', () => {
    const r = capList([1, 2, 3], 3);
    expect(r.truncated).toBe(false);
    expect(r.items).toHaveLength(3);
  });

  it('truncates at cap+1 and reports the TRUE total', () => {
    const r = capList([1, 2, 3, 4], 3);
    expect(r.truncated).toBe(true);
    expect(r.items).toHaveLength(3);
    expect(r.total).toBe(4);
  });

  it('uses the default cap when none is given', () => {
    const r = capList(Array.from({ length: DEFAULT_CAP + 10 }, (_, i) => i));
    expect(r.items).toHaveLength(DEFAULT_CAP);
    expect(r.total).toBe(DEFAULT_CAP + 10);
    expect(r.truncated).toBe(true);
  });

  it('handles an empty list', () => {
    expect(capList([])).toEqual({ items: [], total: 0, truncated: false });
  });

  it('rejects a non-positive cap rather than returning nothing', () => {
    expect(() => capList([1], 0)).toThrowError(/cap must be/);
  });
});

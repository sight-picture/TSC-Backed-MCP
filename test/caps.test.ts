import { describe, expect, it } from 'vitest';
import { DEFAULT_CAP, capList } from '../src/core/caps.js';

describe('capList', () => {
  it('passes a list shorter than the cap through untouched', () => {
    expect(capList([1, 2, 3], 5)).toEqual({
      items: [1, 2, 3],
      total: 3,
      truncated: false,
      cap: 5,
      omitted: 0,
    });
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
    expect(capList([])).toEqual({
      items: [],
      total: 0,
      truncated: false,
      cap: DEFAULT_CAP,
      omitted: 0,
    });
  });

  it('rejects a non-positive cap rather than returning nothing', () => {
    expect(() => capList([1], 0)).toThrowError(/cap must be/);
  });

  it.each([
    ['negative', -1],
    ['fractional', 1.5],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
  ])('rejects a %s cap rather than returning nothing', (_label, cap) => {
    expect(() => capList([1], cap)).toThrowError(/cap must be/);
  });

  it('never hands back the caller’s own array on the untruncated path', () => {
    const input = [1, 2, 3];
    const r = capList(input, 5);
    expect(r.items).not.toBe(input);
    r.items.push(99);
    expect(input).toEqual([1, 2, 3]);
  });

  it('never hands back the caller’s own array on the truncated path', () => {
    const input = [1, 2, 3, 4];
    const r = capList(input, 2);
    expect(r.items).not.toBe(input);
    r.items.push(99);
    expect(input).toEqual([1, 2, 3, 4]);
  });

  it('reports the effective cap and zero omitted when nothing is dropped', () => {
    const r = capList([1, 2, 3], 5);
    expect(r.cap).toBe(5);
    expect(r.omitted).toBe(0);
  });

  it('reports the effective cap and the dropped count when truncating', () => {
    const r = capList([1, 2, 3, 4, 5], 2);
    expect(r.cap).toBe(2);
    expect(r.omitted).toBe(3);
    expect(r.omitted).toBe(r.total - r.cap);
  });

  it('reports DEFAULT_CAP as the effective cap when the caller passes none', () => {
    const under = capList([1, 2, 3]);
    expect(under.cap).toBe(DEFAULT_CAP);
    expect(under.omitted).toBe(0);

    const over = capList(Array.from({ length: DEFAULT_CAP + 10 }, (_, i) => i));
    expect(over.cap).toBe(DEFAULT_CAP);
    expect(over.omitted).toBe(10);
  });
});

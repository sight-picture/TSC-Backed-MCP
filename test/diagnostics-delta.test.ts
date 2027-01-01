import { describe, expect, it } from 'vitest';
import { diagnosticsDelta } from '../src/core/diagnostics-delta.js';

const d = (file: string, code: number, message: string, start?: number) => ({ file, code, message, start });

describe('diagnosticsDelta', () => {
  it('treats a shifted-position identical diagnostic as unchanged', () => {
    const before = [d('a.ts', 2322, "Type 'x' is not assignable", 100)];
    const after = [d('a.ts', 2322, "Type 'x' is not assignable", 250)];
    const r = diagnosticsDelta(before, after);
    expect(r.added).toHaveLength(0);
    expect(r.removed).toHaveLength(0);
  });

  it('reports a genuinely new diagnostic', () => {
    const r = diagnosticsDelta([], [d('a.ts', 2304, 'Cannot find name', 5)]);
    expect(r.added).toHaveLength(1);
  });

  it('reports a removed diagnostic', () => {
    const r = diagnosticsDelta([d('a.ts', 2304, 'Cannot find name', 5)], []);
    expect(r.removed).toHaveLength(1);
  });

  it('distinguishes same code with a different message', () => {
    const r = diagnosticsDelta([d('a.ts', 2304, 'Cannot find name X')], [d('a.ts', 2304, 'Cannot find name Y')]);
    expect(r.added).toHaveLength(1);
    expect(r.removed).toHaveLength(1);
  });

  it('distinguishes the same diagnostic in a different file', () => {
    const r = diagnosticsDelta([d('a.ts', 2304, 'Cannot find name')], [d('b.ts', 2304, 'Cannot find name')]);
    expect(r.added).toHaveLength(1);
    expect(r.removed).toHaveLength(1);
  });

  it('counts duplicates: two identical before, one after, is one removal', () => {
    const before = [d('a.ts', 2304, 'X', 1), d('a.ts', 2304, 'X', 40)];
    const after = [d('a.ts', 2304, 'X', 1)];
    const r = diagnosticsDelta(before, after);
    expect(r.removed).toHaveLength(1);
    expect(r.added).toHaveLength(0);
  });

  it('distinguishes the same file and message but different code', () => {
    const r = diagnosticsDelta([d('a.ts', 2304, 'Cannot find name')], [d('a.ts', 2305, 'Cannot find name')]);
    expect(r.added).toHaveLength(1);
    expect(r.removed).toHaveLength(1);
  });

  it('counts multiplicity: three before, one after, is two removals', () => {
    const before = [d('a.ts', 2304, 'X', 1), d('a.ts', 2304, 'X', 40), d('a.ts', 2304, 'X', 100)];
    const after = [d('a.ts', 2304, 'X', 50)];
    const r = diagnosticsDelta(before, after);
    expect(r.removed).toHaveLength(2);
    expect(r.added).toHaveLength(0);
  });

  it('counts multiplicity: one before, two after, is one addition', () => {
    const before = [d('a.ts', 2304, 'X', 1)];
    const after = [d('a.ts', 2304, 'X', 50), d('a.ts', 2304, 'X', 100)];
    const r = diagnosticsDelta(before, after);
    expect(r.added).toHaveLength(1);
    expect(r.removed).toHaveLength(0);
  });

  it.each(['added', 'removed'] as const)('keeps all %s occurrences of a large same-key surplus in order', direction => {
    const large = Array.from({ length: 150_001 }, (_, start) => d('a.ts', 2304, 'X', start));
    const small = [d('a.ts', 2304, 'X', 0)];
    const delta = direction === 'added' ? diagnosticsDelta(small, large) : diagnosticsDelta(large, small);
    expect(delta[direction === 'added' ? 'removed' : 'added']).toEqual([]);
    expect(delta[direction]).toHaveLength(large.length - 1);
    expect(delta[direction].every((entry, i) => entry.start === i + 1)).toBe(true);
  });

  it('reports the occurrence that actually appeared, not the first sample', () => {
    const before = [d('a.ts', 2304, 'X', 1)];
    const after = [d('a.ts', 2304, 'X', 1), d('a.ts', 2304, 'X', 100)];
    const r = diagnosticsDelta(before, after);
    expect(r.added.map((x) => x.start)).toEqual([100]);
  });

  it('reports distinct occurrences that actually disappeared', () => {
    const before = [d('a.ts', 2304, 'X', 1), d('a.ts', 2304, 'X', 40), d('a.ts', 2304, 'X', 100)];
    const after = [d('a.ts', 2304, 'X', 40)];
    const r = diagnosticsDelta(before, after);
    expect(r.removed.map((x) => x.start)).toEqual([1, 100]);
    expect(r.removed[0]).not.toBe(r.removed[1]);
  });
});

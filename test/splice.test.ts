import { describe, expect, it } from 'vitest';
import { OverlappingChangeError, applyChanges } from '../src/core/splice.js';

const ch = (start: number, length: number, newText: string) => ({ span: { start, length }, newText });

describe('applyChanges', () => {
  it('applies a single replacement', () => {
    expect(applyChanges('abcdef', [ch(2, 2, 'XY')])).toBe('abXYef');
  });

  it('applies multiple length-changing changes given in ascending order', () => {
    // Both replacements change length (1->3 and 2->1), so a naive front-to-back
    // application without sorting would apply the second change at a
    // shifted offset and produce a different, wrong result. Asserting the
    // same expected value as the descending-order case below proves the
    // function sorts by span rather than trusting caller order.
    expect(applyChanges('abcdef', [ch(0, 1, 'AAA'), ch(4, 2, 'E')])).toBe('AAAbcdE');
  });

  it('applies multiple length-changing changes given in descending order', () => {
    expect(applyChanges('abcdef', [ch(4, 2, 'E'), ch(0, 1, 'AAA')])).toBe('AAAbcdE');
  });

  it('handles a zero-length insertion', () => {
    expect(applyChanges('abc', [ch(1, 0, 'XY')])).toBe('aXYbc');
  });

  it('handles adjacent, non-overlapping changes', () => {
    expect(applyChanges('abcd', [ch(0, 2, 'X'), ch(2, 2, 'Y')])).toBe('XY');
  });

  it('handles two insertions at the same offset deterministically', () => {
    // Both are zero-length at 1; changes are applied in descending span order
    // with a descending index tie-break, so the first-listed insertion ends up
    // leftmost (appears first) in the output.
    expect(applyChanges('ab', [ch(1, 0, 'X'), ch(1, 0, 'Y')])).toBe('aXYb');
  });

  it('handles a deletion to end of file', () => {
    expect(applyChanges('abcdef', [ch(3, 3, '')])).toBe('abc');
  });

  it('preserves CRLF outside the edited span', () => {
    expect(applyChanges('a\r\nb\r\nc', [ch(3, 1, 'B')])).toBe('a\r\nB\r\nc');
  });

  it('rejects overlapping changes rather than silently corrupting', () => {
    expect(() => applyChanges('abcdef', [ch(0, 3, 'X'), ch(2, 2, 'Y')])).toThrowError(
      OverlappingChangeError,
    );
  });

  it('rejects a real span that overlaps an earlier real span hidden behind a zero-length insertion', () => {
    // A=[0,10), Z=insert@5, B=[6,9). Adjacent-pair checks miss A/B because Z sits between them.
    const src = 'abcdefghijklmnopqrst';
    expect(() =>
      applyChanges(src, [ch(0, 10, 'AAAA'), ch(5, 0, 'ZZZZ'), ch(6, 3, 'BBBB')]),
    ).toThrowError(OverlappingChangeError);
  });

  it('rejects a zero-length insertion strictly inside a real span', () => {
    expect(() => applyChanges('abcdefghij', [ch(0, 10, 'A'), ch(5, 0, 'Z')])).toThrowError(
      OverlappingChangeError,
    );
  });

  it('allows zero-length insertions exactly at both boundaries of a real span', () => {
    expect(applyChanges('abcdef', [ch(1, 0, 'P'), ch(1, 3, 'X'), ch(4, 0, 'Q')])).toBe('aPXQef');
  });

  it('applies a zero-length insertion at a real span start identically for either input order', () => {
    const P = ch(1, 0, 'P');
    const X = ch(1, 3, 'X');
    const Q = ch(4, 0, 'Q');
    expect(applyChanges('abcdef', [X, P, Q])).toBe('aPXQef');
    expect(applyChanges('abcdef', [P, X, Q])).toBe('aPXQef');
    expect(applyChanges('abcdef', [Q, X, P])).toBe('aPXQef');
    expect(applyChanges('abcdef', [X, P])).toBe('aPXef');
  });

  it('rejects a negative span length', () => {
    expect(() => applyChanges('0123456789', [ch(5, -2, 'X')])).toThrowError(/out of range/);
  });

  it('rejects a negative span start', () => {
    expect(() => applyChanges('abc', [ch(-1, 1, 'X')])).toThrowError(/out of range/);
  });

  it('rejects a span beyond the source length', () => {
    expect(() => applyChanges('abc', [ch(2, 5, 'X')])).toThrowError(/out of range/);
  });

  it('returns the source unchanged for an empty change list', () => {
    expect(applyChanges('abc', [])).toBe('abc');
  });
});

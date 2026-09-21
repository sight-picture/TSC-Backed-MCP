import { describe, expect, it } from 'vitest';
import { OverlappingChangeError, applyChanges } from '../src/core/splice.js';

const ch = (start: number, length: number, newText: string) => ({ span: { start, length }, newText });

describe('applyChanges', () => {
  it('applies a single replacement', () => {
    expect(applyChanges('abcdef', [ch(2, 2, 'XY')])).toBe('abXYef');
  });

  it('applies multiple changes given in ascending order', () => {
    expect(applyChanges('abcdef', [ch(0, 1, 'A'), ch(4, 2, 'EF')])).toBe('Abcd' + 'EF');
  });

  it('applies multiple changes given in descending order', () => {
    expect(applyChanges('abcdef', [ch(4, 2, 'EF'), ch(0, 1, 'A')])).toBe('AbcdEF');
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

  it('rejects a span beyond the source length', () => {
    expect(() => applyChanges('abc', [ch(2, 5, 'X')])).toThrowError(/out of range/);
  });

  it('returns the source unchanged for an empty change list', () => {
    expect(applyChanges('abc', [])).toBe('abc');
  });
});

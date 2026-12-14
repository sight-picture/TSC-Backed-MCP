import { describe, expect, it } from 'vitest';
import { LineIndex, codeIdentifiers } from '../src/core/position.js';
import { cutUnits, tailUnits } from '../src/core/text.js';
import { hitFactory } from '../src/worker/context.js';

const PAIR = '\u{1F600}';

describe('cutUnits', () => {
  it('returns a string within the bound unchanged', () => {
    expect(cutUnits('ab' + PAIR, 4)).toBe('ab' + PAIR);
  });

  it('keeps the head, one unit short of the bound when the cut would split a pair', () => {
    expect(cutUnits('abcd', 2)).toBe('ab');
    expect(cutUnits('a' + PAIR + 'b', 2)).toBe('a');
    expect(cutUnits('a' + PAIR + 'b', 3)).toBe('a' + PAIR);
    expect(cutUnits('abc', 0)).toBe('');
  });
});

describe('tailUnits', () => {
  it('returns a string within the bound unchanged, even one that already starts mid-pair', () => {
    expect(tailUnits('ab' + PAIR, 4)).toBe('ab' + PAIR);
    expect(tailUnits('\uDE00a', 2)).toBe('\uDE00a');
  });

  it('keeps the tail, one unit short of the bound when the cut would split a pair', () => {
    expect(tailUnits('abcd', 2)).toBe('cd');
    expect(tailUnits('a' + PAIR + 'b', 2)).toBe('b');
    expect(tailUnits('a' + PAIR + 'b', 3)).toBe(PAIR + 'b');
    expect(tailUnits('abc', 0)).toBe('');
  });
});

describe('hit src', () => {
  it('is cut without splitting a surrogate pair', () => {
    const text = 'x /*' + 'a'.repeat(155) + '\u{1F600}*/';
    const fake = { sourcePositions: () => ({ index: new LineIndex(text), tokens: codeIdentifiers(text) }) };
    const hit = hitFactory()(fake as never, '/r/a.ts', 0, 1);
    expect(hit.src).toBe(text.slice(0, 159));
  });
});

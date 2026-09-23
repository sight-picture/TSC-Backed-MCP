import { describe, expect, it } from 'vitest';
import { buildKindNamer } from '../src/core/syntax-kind-names.js';

// Shaped like a TypeScript numeric enum object: forward names, plus reverse number→name strings.
const ENUM = {
  A: 1,
  FirstMarker: 1,
  B: 2,
  LastMarker: 2,
  C: 3,
  FirstOnly: 9,
  // reverse mappings, as a real enum object carries them (must be ignored)
  1: 'FirstMarker',
  2: 'LastMarker',
  3: 'C',
  9: 'FirstOnly',
};

describe('buildKindNamer', () => {
  const name = buildKindNamer(ENUM);

  it('names a value by its first non-marker name, even when a First*/Last* alias is declared after it', () => {
    expect(name(1)).toBe('A');
    expect(name(2)).toBe('B');
  });

  it('names an unaliased value directly', () => {
    expect(name(3)).toBe('C');
  });

  it('falls back to the marker name when a value has only markers', () => {
    expect(name(9)).toBe('FirstOnly');
  });

  it('a marker declared BEFORE the real name does not win', () => {
    expect(buildKindNamer({ FirstX: 5, X: 5 })(5)).toBe('X');
  });

  it('an unknown value is labelled, never undefined', () => {
    expect(name(99)).toBe('Unknown(99)');
  });
});

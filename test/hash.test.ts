import { describe, expect, it } from 'vitest';
import { hashContent } from '../src/core/hash.js';

describe('hashContent', () => {
  it('produces sha256 hash', () => {
    // sha256 of "abc" = ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad
    expect(hashContent('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('is deterministic', () => {
    const input = 'test content 123';
    const hash1 = hashContent(input);
    const hash2 = hashContent(input);
    expect(hash1).toBe(hash2);
  });

  it('produces different hashes for different line endings', () => {
    const hashLf = hashContent('a\nb');
    const hashCrlf = hashContent('a\r\nb');
    expect(hashLf).not.toBe(hashCrlf);
  });
});

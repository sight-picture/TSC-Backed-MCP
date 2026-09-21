import { describe, expect, it } from 'vitest';
import { PathEscapeError, assertWithinRoot, normalizePath } from '../src/core/paths.js';

describe('normalizePath', () => {
  it('converts separators and collapses traversal', () => {
    expect(normalizePath('C:\\r\\src\\..\\src\\a.ts')).toBe('C:/r/src/a.ts');
  });
});

describe('assertWithinRoot', () => {
  it('accepts a file inside the root', () => {
    expect(assertWithinRoot('C:/r/src/a.ts', 'C:/r')).toBe('C:/r/src/a.ts');
  });

  it('rejects traversal that escapes the root', () => {
    expect(() => assertWithinRoot('C:/r/../other/a.ts', 'C:/r')).toThrowError(PathEscapeError);
  });

  it('rejects a sibling directory that merely shares a prefix', () => {
    // 'C:/root-evil' must not pass a naive startsWith('C:/root') check.
    expect(() => assertWithinRoot('C:/root-evil/a.ts', 'C:/root')).toThrowError(PathEscapeError);
  });

  it('accepts differing drive-letter case on win32', () => {
    expect(() => assertWithinRoot('c:/r/src/a.ts', 'C:/r')).not.toThrow();
  });

  it('accepts differing path case on win32', () => {
    expect(() => assertWithinRoot('C:/R/SRC/a.ts', 'C:/r')).not.toThrow();
  });

  it('rejects the root itself being escaped by an absolute other-drive path', () => {
    expect(() => assertWithinRoot('D:/r/src/a.ts', 'C:/r')).toThrowError(PathEscapeError);
  });
});

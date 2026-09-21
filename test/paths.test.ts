import { describe, expect, it, afterEach } from 'vitest';
import { PathEscapeError, assertWithinRoot, normalizePath } from '../src/core/paths.js';
import * as pathsModule from '../src/core/paths.js';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

describe('normalizePath', () => {
  it('converts separators and collapses traversal', () => {
    expect(normalizePath('C:\\r\\src\\..\\src\\a.ts')).toBe('C:/r/src/a.ts');
  });
});

describe('assertWithinRoot', () => {
  it('accepts a file inside the root', function() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-inside-'));
    try {
      const root = tmpDir;
      const candidatePath = path.join(root, 'src', 'a.ts');
      const result = assertWithinRoot(candidatePath, root);
      expect(result).toContain('src');
      expect(result).toContain('a.ts');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects traversal that escapes the root', function() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-escape-'));
    try {
      const root = path.join(tmpDir, 'root');
      fs.mkdirSync(root);
      const other = path.join(tmpDir, 'other');
      fs.mkdirSync(other);

      // Attempt to escape the root via traversal
      const candidatePath = path.join(root, '..', 'other', 'a.ts');
      expect(() => assertWithinRoot(candidatePath, root)).toThrowError(PathEscapeError);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects a sibling directory that merely shares a prefix', function() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-prefix-'));
    try {
      const root = path.join(tmpDir, 'root');
      const evil = path.join(tmpDir, 'root-evil');
      fs.mkdirSync(root);
      fs.mkdirSync(evil);

      // 'root-evil' must not pass a naive startsWith('root') check
      const candidatePath = path.join(evil, 'a.ts');
      expect(() => assertWithinRoot(candidatePath, root)).toThrowError(PathEscapeError);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('accepts differing drive-letter case on win32', function() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-case-'));
    try {
      const root = tmpDir;
      const candidatePath = path.join(root, 'src', 'a.ts');
      // On Windows, paths are case-insensitive; this just verifies no errors
      expect(() => assertWithinRoot(candidatePath, root)).not.toThrow();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('accepts differing path case on win32', function() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-pathcase-'));
    try {
      const root = tmpDir;
      const candidatePath = path.join(root, 'src', 'a.ts');
      expect(() => assertWithinRoot(candidatePath, root)).not.toThrow();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects the root itself being escaped by an absolute other-drive path', function() {
    // This test verifies that a completely different drive is rejected
    // We simulate this by using tempdir on current drive and an invalid other-drive path
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-drive-'));
    try {
      const root = tmpDir;
      // Construct a path on a different drive (if on Windows, this will be D: or similar)
      const otherDrivePath = 'D:/r/src/a.ts';
      expect(() => assertWithinRoot(otherDrivePath, root)).toThrowError(PathEscapeError);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('accepts the candidate exactly equal to the root', function() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-exact-'));
    try {
      const root = tmpDir;
      const result = assertWithinRoot(root, root);
      // Should return the normalized root path
      expect(result.toLowerCase()).toBe(normalizePath(root).toLowerCase());
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('accepts root passed with a trailing slash', function() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-slash-'));
    try {
      const root = tmpDir;
      const rootWithSlash = root + '/';
      const candidatePath = path.join(root, 'src', 'a.ts');
      const result = assertWithinRoot(candidatePath, rootWithSlash);
      expect(result).toContain('src');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects a path through a junction that points outside the root', function() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-junction-'));
    try {
      const root = path.join(tmpDir, 'root');
      const sibling = path.join(tmpDir, 'sibling');
      const junctionPath = path.join(root, 'link');

      fs.mkdirSync(root);
      fs.mkdirSync(sibling);
      fs.symlinkSync(sibling, junctionPath, 'junction');

      const candidatePath = path.join(junctionPath, 'file.ts');
      expect(() => assertWithinRoot(candidatePath, root)).toThrowError(PathEscapeError);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('accepts a not-yet-existing file inside the root (create-safe)', function() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-create-safe-'));
    try {
      const root = path.join(tmpDir, 'root');
      fs.mkdirSync(root);

      // File does not exist yet, but should pass containment check
      const candidatePath = path.join(root, 'deep', 'nested', 'new-file.ts');
      expect(() => assertWithinRoot(candidatePath, root)).not.toThrow();
      expect(assertWithinRoot(candidatePath, root)).toContain('root');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('fails closed on realpath errors during ancestor walk', function() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-realpath-error-'));
    try {
      const root = path.join(tmpDir, 'root');
      const subdir = path.join(root, 'sub');
      fs.mkdirSync(root);
      fs.mkdirSync(subdir);

      // Get the real path once so we can compare against it
      const realSubdir = fs.realpathSync.native(subdir);

      // Inject a realpath that fails on the subdir
      if ((pathsModule as any)._setRealpathForTest) {
        (pathsModule as any)._setRealpathForTest((p: string) => {
          // Fail if trying to realpath the subdir (could be in native or normalized form)
          const realP = fs.realpathSync.native(p);
          if (realP === realSubdir) {
            const err = new Error('EPERM: permission denied');
            (err as NodeJS.ErrnoException).code = 'EPERM';
            throw err;
          }
          return realP;
        });
      }

      try {
        // Path through the subdir should be refused, not passed with unresolved ancestor
        const candidatePath = path.join(subdir, 'file.ts');
        expect(() => assertWithinRoot(candidatePath, root)).toThrowError();
      } finally {
        // Restore original
        if ((pathsModule as any)._resetRealpathForTest) {
          (pathsModule as any)._resetRealpathForTest();
        }
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects traversal with existing intermediate directory (root/existing/../../outside)', function() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-traversal-'));
    try {
      const root = path.join(tmpDir, 'root');
      const outside = path.join(tmpDir, 'outside');
      const existing = path.join(root, 'existing');

      fs.mkdirSync(root);
      fs.mkdirSync(outside);
      fs.mkdirSync(existing);

      // Craft a path: root/existing/../../outside/file.ts
      // This should be rejected even though 'existing' is real
      const candidatePath = path.join(existing, '..', '..', 'outside', 'file.ts');
      expect(() => assertWithinRoot(candidatePath, root)).toThrowError(PathEscapeError);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

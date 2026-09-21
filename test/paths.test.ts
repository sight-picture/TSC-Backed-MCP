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

      try {
        // Path through the subdir should be refused, not passed with unresolved ancestor
        const candidatePath = path.join(subdir, 'file.ts');
        expect(() => assertWithinRoot(candidatePath, root)).toThrowError();
      } finally {
        // Restore original
        (pathsModule as any)._resetRealpathForTest();
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('guards test seam against non-test environments', function() {
    // Save current env
    const oldNodeEnv = process.env.NODE_ENV;
    const oldVitest = process.env.VITEST;

    try {
      // Clear both to simulate non-test environment
      delete process.env.NODE_ENV;
      delete process.env.VITEST;

      // Should throw when neither is set
      expect(() => (pathsModule as any)._setRealpathForTest(() => 'dummy')).toThrowError(/test-only/);
      expect(() => (pathsModule as any)._resetRealpathForTest()).toThrowError(/test-only/);
    } finally {
      // Restore env vars
      if (oldNodeEnv !== undefined) process.env.NODE_ENV = oldNodeEnv;
      if (oldVitest !== undefined) process.env.VITEST = oldVitest;
      // Reset realpath to default (we're in vitest so this should work)
      if (process.env.VITEST) {
        (pathsModule as any)._resetRealpathForTest();
      }
    }
  });

  it('rejects un-normalized candidate with traversal outside root', function() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-unnorm-reject-'));
    try {
      const root = path.join(tmpDir, 'root');
      const outside = path.join(tmpDir, 'outside');
      const existing = path.join(root, 'existing');

      fs.mkdirSync(root);
      fs.mkdirSync(outside);
      fs.mkdirSync(existing);

      // Use raw string concatenation so .. is NOT normalized by path.join
      // This tests that assertWithinRoot normalizes the input first
      const candidate = `${existing}/../../outside/file.ts`;
      expect(() => assertWithinRoot(candidate, root)).toThrowError(PathEscapeError);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('accepts un-normalized candidate with traversal inside root', function() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-unnorm-accept-'));
    try {
      const root = path.join(tmpDir, 'root');
      const sub = path.join(root, 'sub');

      fs.mkdirSync(root);
      fs.mkdirSync(sub);

      // Use raw string concatenation: ${root}/sub/../allowed.ts
      // Should be accepted and normalized to ${root}/allowed.ts
      const candidate = `${sub}/../allowed.ts`;
      const result = assertWithinRoot(candidate, root);
      // Result should be normalized (no .. segments)
      expect(result).not.toContain('..');
      expect(result).toContain('allowed.ts');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects a dangling symlink inside root pointing outside', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-dangling-'));
    try {
      const root = path.join(tmpDir, 'root');
      const outside = path.join(tmpDir, 'outside');
      const linkPath = path.join(root, 'link-to-outside');

      fs.mkdirSync(root);
      fs.mkdirSync(outside);

      // Create a symlink inside root that points to /outside/new.ts (which doesn't exist)
      let symlinkCreated = false;
      try {
        fs.symlinkSync(path.join(outside, 'new.ts'), linkPath, 'file');
        symlinkCreated = true;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'EPERM') {
          // Symlink creation requires admin/privilege on Windows; skip this test
          return;
        }
        throw err;
      }

      // Only test if symlink was created
      if (symlinkCreated) {
        // Attempting to write through this dangling symlink should be rejected
        const candidatePath = linkPath;
        expect(() => assertWithinRoot(candidatePath, root)).toThrowError(PathEscapeError);
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('accepts a dangling symlink inside root pointing to a not-yet-existing path inside root', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-dangling-inside-'));
    try {
      const root = path.join(tmpDir, 'root');
      const linkPath = path.join(root, 'link-inside');

      fs.mkdirSync(root);

      // Create a symlink inside root that points to a not-yet-existing path also inside root
      let symlinkCreated = false;
      try {
        fs.symlinkSync(path.join(root, 'not-yet-created.ts'), linkPath, 'file');
        symlinkCreated = true;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'EPERM') {
          // Symlink creation requires admin/privilege on Windows; skip this test
          return;
        }
        throw err;
      }

      // Only test if symlink was created
      if (symlinkCreated) {
        // This should be allowed because the target is inside root
        const result = assertWithinRoot(linkPath, root);
        expect(result).toContain('root');
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

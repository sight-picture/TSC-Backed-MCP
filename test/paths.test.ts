import { describe, expect, it, afterEach } from 'vitest';
import { errorCodeOf } from '../src/core/error-codes.js';
import {
  PathEscapeError,
  WorkspaceRootResolutionError,
  assertWithinRoot,
  normalizePath,
  parentDir,
  pathKey,
} from '../src/core/paths.js';
import * as pathsModule from '../src/core/paths.js';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

// Junction/symlink capability probed ONCE; junction tests skip explicitly (and visibly) when unavailable.
const canJunction = (() => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-probe-'));
  try {
    fs.mkdirSync(path.join(d, 'target'));
    fs.symlinkSync(path.join(d, 'target'), path.join(d, 'link'), 'junction');
    return true;
  } catch {
    return false;
  } finally {
    fs.rmSync(d, { recursive: true, force: true });
  }
})();

describe('normalizePath', () => {
  it('converts separators and collapses traversal', () => {
    expect(normalizePath('C:\\r\\src\\..\\src\\a.ts')).toBe('C:/r/src/a.ts');
  });

  it('keeps both leading slashes of a UNC root', () => {
    expect(normalizePath('//server/share/proj/x.ts')).toBe('//server/share/proj/x.ts');
    expect(normalizePath('\\\\server\\share\\proj\\..\\proj\\x.ts')).toBe(
      '//server/share/proj/x.ts'
    );
  });

  it('clamps traversal at the root instead of returning a relative path', () => {
    expect(normalizePath('C:/../x')).toBe('C:/x');
    expect(normalizePath('C:/a/../../b')).toBe('C:/b');
    expect(normalizePath('//srv/share/../../x')).toBe('//srv/share/x');
    expect(normalizePath('/../x')).toBe('/x');
  });

  it('round-trips bare roots with their trailing slash', () => {
    expect(normalizePath('C:/')).toBe('C:/');
    expect(normalizePath('c:\\')).toBe('C:/');
    expect(normalizePath('//srv/share')).toBe('//srv/share/');
    expect(normalizePath('//srv/share/')).toBe('//srv/share/');
  });

  it('collapses traversal in a plain relative path without rooting it', () => {
    expect(normalizePath('a/./b/../c')).toBe('a/c');
    expect(normalizePath('a\\b\\..\\c')).toBe('a/c');
  });

  it('normalizes the empty string to "."', () => {
    expect(normalizePath('')).toBe('.');
  });

  it('does not clamp .. in a drive-relative path (relative to the drive cwd)', () => {
    expect(normalizePath('C:foo/../../bar')).toBe('C:../bar');
  });

  it('keeps a bare drive-relative C: as-is and uppercases a drive-relative letter', () => {
    expect(normalizePath('C:')).toBe('C:');
    expect(normalizePath('c:foo')).toBe('C:foo');
  });
});

describe('parentDir', () => {
  it('returns the drive root (with its slash) for a file at the drive root', () => {
    expect(parentDir('C:/tsconfig.json')).toBe('C:/');
  });

  it('returns the UNC root (with its slash) for a file at the share root', () => {
    expect(parentDir('//srv/share/tsconfig.json')).toBe('//srv/share/');
  });

  it('matches posix.dirname below the root', () => {
    expect(parentDir('C:/proj/sub/tsconfig.json')).toBe('C:/proj/sub');
    expect(parentDir('//srv/share/proj/tsconfig.json')).toBe('//srv/share/proj');
    expect(parentDir('/r/tsconfig.json')).toBe('/r');
    expect(parentDir('/r/src/tsconfig.json')).toBe('/r/src');
    expect(parentDir('/tsconfig.json')).toBe('/');
  });

  it('treats a root as its own parent', () => {
    expect(parentDir('C:/')).toBe('C:/');
    expect(parentDir('//srv/share')).toBe('//srv/share/');
    expect(parentDir('/')).toBe('/');
  });

  it('uses posix.dirname for a drive-relative path (no root to preserve)', () => {
    expect(parentDir('C:foo/bar.json')).toBe('C:foo');
  });
});

describe('pathKey', () => {
  it('collapses .. and unifies separators', () => {
    expect(pathKey('/r/src/../src/a.ts')).toBe(pathKey('\\r\\src\\a.ts'));
  });

  it('keys a UNC path by its full root', () => {
    expect(pathKey('//srv/share/a.ts')).toBe(pathKey('\\\\srv\\share\\a.ts'));
    expect(pathKey('//srv/share/a.ts')).not.toBe(pathKey('/srv/share/a.ts'));
  });

  it.skipIf(process.platform !== 'win32')('folds case (incl. drive letter) on win32', () => {
    expect(pathKey('c:\\R\\Src\\A.ts')).toBe(pathKey('C:/r/src/a.ts'));
  });

  it.skipIf(process.platform === 'win32')('is case-sensitive on POSIX', () => {
    expect(pathKey('/r/SRC/a.ts')).not.toBe(pathKey('/r/src/a.ts'));
  });
});

describe('assertWithinRoot', () => {
  it('identifies a vanished workspace root separately from a path escape', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-vanished-'));
    fs.rmdirSync(root);
    let failure: unknown;
    try {
      assertWithinRoot(path.join(root, 'a.ts'), root);
    } catch (error) {
      failure = error;
    }
    expect(failure).not.toBeInstanceOf(PathEscapeError);
    expect(failure).toBeInstanceOf(WorkspaceRootResolutionError);
    expect(failure).toMatchObject({
      name: 'WorkspaceRootResolutionError',
      message: `Workspace root failed to resolve: ${root} (ENOENT)`,
    });
    expect(errorCodeOf(failure)).toBe('WorkspaceRootResolution');
  });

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

  // The real realpath (native) re-cases existing ancestors to on-disk casing, which would hide a
  // missing case fold. These tests inject an identity realpath so the candidate/root spelling
  // difference reaches the containment comparison itself.
  const flipDriveCase = (p: string): string => {
    const first = p[0]!;
    return (first === first.toLowerCase() ? first.toUpperCase() : first.toLowerCase()) + p.slice(1);
  };

  it.skipIf(process.platform !== 'win32')('accepts a candidate whose drive-letter case differs from root (win32)', function() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-case-'));
    try {
      const root = fs.realpathSync.native(tmpDir);
      (pathsModule as any)._setRealpathForTest((p: string) => p);
      try {
        const candidatePath = flipDriveCase(path.join(root, 'src', 'a.ts'));
        expect(candidatePath[0]).not.toBe(root[0]); // the spellings really differ
        expect(() => assertWithinRoot(candidatePath, root)).not.toThrow();
      } finally {
        (pathsModule as any)._resetRealpathForTest();
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform !== 'win32')('accepts a candidate whose path case differs from root (win32)', function() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-pathcase-'));
    try {
      const root = fs.realpathSync.native(tmpDir);
      (pathsModule as any)._setRealpathForTest((p: string) => p);
      try {
        const candidatePath = path.join(root, 'src', 'a.ts').toUpperCase();
        expect(candidatePath).not.toBe(path.join(root, 'src', 'a.ts'));
        expect(() => assertWithinRoot(candidatePath, root)).not.toThrow();
      } finally {
        (pathsModule as any)._resetRealpathForTest();
      }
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

  it.each(['direct', 'alias'])('accepts the candidate exactly equal to the root (%s)', function(spelling) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-exact-'));
    const physicalRoot = spelling === 'alias' ? path.join(tmpDir, 'physical') : tmpDir;
    try {
      if (spelling === 'alias') {
        fs.mkdirSync(physicalRoot);
        expect(pathKey(tmpDir)).not.toBe(pathKey(physicalRoot));
        pathsModule._setRealpathForTest((p) => pathKey(p) === pathKey(tmpDir) ? fs.realpathSync.native(physicalRoot) : fs.realpathSync.native(p));
      }
      const root = tmpDir;
      const result = assertWithinRoot(root, root);
      // Returns the normalized physical root, including when its given spelling is an alias.
      expect(result).toBe(normalizePath(fs.realpathSync.native(physicalRoot)));
    } finally {
      pathsModule._resetRealpathForTest();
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

  it.skipIf(!canJunction)('rejects a path through a junction that points outside the root', function() {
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
        expect(() => assertWithinRoot(candidatePath, root)).toThrowError(PathEscapeError);
        expect(() => assertWithinRoot(candidatePath, root)).toThrowError(/realpath failed on ancestor: EPERM/);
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

  it.skipIf(!canJunction)('rejects a dangling junction inside root whose target was outside', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-dangling-junc-'));
    try {
      const root = path.join(tmpDir, 'root');
      const outside = path.join(tmpDir, 'outside');
      const targetDir = path.join(outside, 'target');
      const junctionPath = path.join(root, 'junction-to-outside');

      fs.mkdirSync(root);
      fs.mkdirSync(outside);
      fs.mkdirSync(targetDir);

      // Create a junction inside root pointing to a dir outside root
      fs.symlinkSync(targetDir, junctionPath, 'junction');

      // Now delete the target so the junction dangles
      fs.rmSync(targetDir, { recursive: true, force: true });

      // Attempting to traverse through this dangling junction should be rejected
      expect(() => assertWithinRoot(junctionPath, root)).toThrowError(PathEscapeError);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it.skipIf(!canJunction)('rejects a live junction inside root pointing outside', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-live-junc-'));
    try {
      const root = path.join(tmpDir, 'root');
      const outside = path.join(tmpDir, 'outside');
      const junctionPath = path.join(root, 'junction-to-outside');

      fs.mkdirSync(root);
      fs.mkdirSync(outside);

      // Create a junction inside root pointing to a live dir outside root
      fs.symlinkSync(outside, junctionPath, 'junction');

      // Attempting to traverse through this junction should be rejected
      expect(() => assertWithinRoot(junctionPath, root)).toThrowError(PathEscapeError);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });


  // Two junctions that point at each other (a/to-b -> b, b/to-a -> a) are NOT a resolution loop:
  // each link resolves in one hop to a directory inside the root, so containment must accept it
  // and return the resolved (real) target, not the link.
  it.skipIf(!canJunction)('accepts mutually-referencing junctions that resolve inside the root', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-cycle-'));
    try {
      const root = path.join(tmpDir, 'root');
      const dirA = path.join(root, 'a');
      const dirB = path.join(root, 'b');
      const juncAtoB = path.join(dirA, 'to-b');
      const juncBtoA = path.join(dirB, 'to-a');

      fs.mkdirSync(root);
      fs.mkdirSync(dirA);
      fs.mkdirSync(dirB);
      fs.symlinkSync(dirB, juncAtoB, 'junction');
      fs.symlinkSync(dirA, juncBtoA, 'junction');

      const result = assertWithinRoot(juncAtoB, root);
      expect(pathsModule.pathKey(result)).toBe(pathsModule.pathKey(fs.realpathSync.native(dirB)));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('fails closed with PathEscapeError when realpath reports a link cycle (ELOOP)', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc-mcp-eloop-'));
    try {
      const root = path.join(tmpDir, 'root');
      const subdir = path.join(root, 'sub');
      fs.mkdirSync(subdir, { recursive: true });
      const realSubdir = fs.realpathSync.native(subdir);
      (pathsModule as any)._setRealpathForTest((p: string) => {
        const realP = fs.realpathSync.native(p);
        if (realP === realSubdir) {
          const err = new Error('ELOOP: too many symbolic links');
          (err as NodeJS.ErrnoException).code = 'ELOOP';
          throw err;
        }
        return realP;
      });
      try {
        const e = (() => {
          try {
            assertWithinRoot(path.join(subdir, 'f.ts'), root);
          } catch (err) {
            return err;
          }
          throw new Error('should have thrown');
        })();
        expect(e).toBeInstanceOf(PathEscapeError);
        expect((e as Error).message).toMatch(/dangling or unresolvable link/);
      } finally {
        (pathsModule as any)._resetRealpathForTest();
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

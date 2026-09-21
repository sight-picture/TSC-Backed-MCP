import { posix } from 'node:path';
import * as fs from 'node:fs';
import * as path from 'node:path';

export class PathEscapeError extends Error {
  constructor(candidate: string, root: string) {
    super(`${candidate} is outside the workspace root ${root}`);
    this.name = 'PathEscapeError';
  }
}

export function normalizePath(p: string): string {
  const slashed = p.replace(/\\/g, '/');
  const norm = posix.normalize(slashed);
  return norm.replace(/^([a-zA-Z]):/, (_m, d: string) => `${d.toUpperCase()}:`);
}

function cmpKey(p: string): string {
  const n = normalizePath(p);
  return process.platform === 'win32' ? n.toLowerCase() : n;
}

// Injectable seam for testing: allows tests to inject a custom realpath function
// Gated: only callable from test environment (via NODE_ENV or VITEST env vars)
let _realpathImpl = (p: string) => fs.realpathSync.native(p);

export function _setRealpathForTest(fn: (p: string) => string) {
  if (process.env.NODE_ENV !== 'test' && !process.env.VITEST) {
    throw new Error('_setRealpathForTest is test-only');
  }
  _realpathImpl = fn;
}

export function _resetRealpathForTest() {
  if (process.env.NODE_ENV !== 'test' && !process.env.VITEST) {
    throw new Error('_resetRealpathForTest is test-only');
  }
  _realpathImpl = (p: string) => fs.realpathSync.native(p);
}

function resolveRealPath(candidate: string): string {
  // Normalize the raw candidate first to make path-traversal safety explicit.
  // This ensures that C:/root/existing/../../outside/file.ts becomes C:/outside/file.ts
  // before the ancestor walk, not relying on implicit OS path canonicalization.
  const normalized = normalizePath(candidate);

  // Walk up to the deepest existing ancestor, realpath it, then re-append remaining segments.
  // This allows the function to work with not-yet-existing paths (create-safe) while
  // still seeing through junctions and symlinks.
  let current = normalized;
  const segments: string[] = [];
  const visitedSymlinks = new Set<string>(); // Guard against symlink cycles
  const SYMLINK_CYCLE_LIMIT = 40;

  // Helper: check if a path exists without following symlinks (for dangling symlink detection)
  function pathExists(p: string): boolean {
    try {
      fs.lstatSync(p); // lstat doesn't follow symlinks
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return false;
      }
      // For other errors (EPERM, etc.), treat as existing to fail closed
      return true;
    }
  }

  // Helper: resolve a symlink target and continue the walk
  function resolveSymlinkTarget(linkPath: string): string {
    if (visitedSymlinks.size >= SYMLINK_CYCLE_LIMIT) {
      throw new PathEscapeError(
        candidate,
        `(too many symlink hops, possible cycle)`
      );
    }

    const key = normalizePath(linkPath).toLowerCase();
    if (visitedSymlinks.has(key)) {
      throw new PathEscapeError(
        candidate,
        `(symlink cycle detected)`
      );
    }
    visitedSymlinks.add(key);

    let target: string;
    try {
      target = fs.readlinkSync(linkPath, 'utf8');
    } catch (err) {
      // If readlink fails, treat as a regular path
      return linkPath;
    }

    // Resolve relative symlink targets relative to the symlink's directory
    if (!path.isAbsolute(target)) {
      target = path.join(path.dirname(linkPath), target);
    }

    return normalizePath(target);
  }

  // Walk up from candidate to find deepest existing ancestor
  // Use lstat to detect dangling symlinks (which existsSync would skip)
  while (current) {
    let stat: fs.Stats | null = null;
    let isSymlink = false;

    try {
      stat = fs.lstatSync(current);
      isSymlink = stat.isSymbolicLink();
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        // Non-ENOENT error (permission, etc.) - treat as existing to fail closed
        break;
      }
      // ENOENT: path doesn't exist, continue walking up
      const parent = path.dirname(current);
      if (parent === current) break; // Hit filesystem root
      segments.unshift(path.basename(current));
      current = parent;
      continue;
    }

    // Path exists (either regular file/dir or a symlink)
    // If it's a symlink, resolve its target and continue from there
    if (isSymlink) {
      const target = resolveSymlinkTarget(current);
      // If the symlink target escapes, we need to detect that at containment-check time
      // Continue walking from the symlink (it will be realpathi'ed later)
      break;
    }

    // Regular existing path - realpath it and we're done walking up
    break;
  }

  // If we've walked all the way to empty or nothing exists, just return normalized
  if (!current || current === '.' || current === '') {
    return normalized;
  }

  // Realpath the existing ancestor (this resolves junctions/symlinks).
  // Must not swallow errors: if realpath fails on an existing path, that is
  // an access or loop error, not a nonexistence case. We must fail closed.
  let realAncestor: string;
  try {
    realAncestor = _realpathImpl(current);
  } catch (err) {
    // Realpath failed on an existing path: access denied, loop, or other error.
    // We cannot verify containment safely; refuse the path.
    throw new PathEscapeError(
      candidate,
      `(realpath failed on ancestor: ${(err as NodeJS.ErrnoException).code || 'unknown error'})`
    );
  }

  // Re-append remaining segments and normalize
  const reconstructed = segments.length > 0 ? path.join(realAncestor, ...segments) : realAncestor;
  return normalizePath(reconstructed);
}

export function assertWithinRoot(candidate: string, root: string): string {
  // Resolve root with realpathSync - workspace root must exist (fail closed)
  let resolvedRoot: string;
  try {
    resolvedRoot = _realpathImpl(root);
  } catch (err) {
    throw new Error(
      `Workspace root failed to resolve: ${root} (${(err as NodeJS.ErrnoException).code || 'unknown error'})`
    );
  }

  // Resolve candidate using create-safe approach
  const resolvedCandidate = resolveRealPath(candidate);

  // Normalize both for comparison
  const r = normalizePath(resolvedRoot);
  const c = normalizePath(resolvedCandidate);

  const ck = cmpKey(c);
  const rk = cmpKey(r).replace(/\/+$/, '') + '/';

  // Use the existing containment check: separator-append prefix guard
  if (ck !== cmpKey(r) && !ck.startsWith(rk)) throw new PathEscapeError(candidate, root);

  return c;
}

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

/**
 * THE path identity key: normalized (separators, `..`, drive-letter case) and, on win32, case-folded.
 * Compare or key any path by this; never by raw string.
 */
export function pathKey(p: string): string {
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

  // Walk up from candidate to find deepest existing ancestor
  while (current) {
    let stat: fs.Stats | null = null;

    try {
      stat = fs.lstatSync(current);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') {
        // Path doesn't exist, continue walking up
        const parent = path.dirname(current);
        if (parent === current) break; // Hit filesystem root
        segments.unshift(path.basename(current));
        current = parent;
        continue;
      }
      // Non-ENOENT lstat error (e.g. ENOTDIR, EACCES): continue walking up
      const parent = path.dirname(current);
      if (parent === current) break;
      segments.unshift(path.basename(current));
      current = parent;
      continue;
    }

    // Path exists (either regular file/dir or a symlink/junction).
    // Break here and realpath it to detect dangling links and cycles.
    break;
  }

  // If we've walked all the way to empty or nothing exists, just return normalized
  if (!current || current === '.' || current === '') {
    return normalized;
  }

  // Realpath the existing ancestor (this resolves junctions/symlinks).
  // Dangling symlinks/junctions and cycles cause realpath to throw:
  // - ENOENT: dangling link (target doesn't exist)
  // - ELOOP: symlink/junction cycle or too many hops
  // We fail closed on either case.
  let realAncestor: string;
  try {
    realAncestor = _realpathImpl(current);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ELOOP') {
      // Dangling link or cycle: this path cannot be safely resolved
      throw new PathEscapeError(candidate, `(dangling or unresolvable link: ${current})`);
    }
    // Other realpath errors (access denied, etc.): refuse the path
    throw new PathEscapeError(
      candidate,
      `(realpath failed on ancestor: ${code || 'unknown error'})`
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

  const ck = pathKey(c);
  const rk = pathKey(r).replace(/\/+$/, '') + '/';

  // Use the existing containment check: separator-append prefix guard
  if (ck !== pathKey(r) && !ck.startsWith(rk)) throw new PathEscapeError(candidate, root);

  return c;
}

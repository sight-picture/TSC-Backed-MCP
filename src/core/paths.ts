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

  // Walk up from candidate to find deepest existing ancestor
  while (current && !fs.existsSync(current)) {
    const parent = path.dirname(current);
    // Stop if we've reached a root or hit a cycle (dirname returns same path)
    if (parent === current) break;
    segments.unshift(path.basename(current));
    current = parent;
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

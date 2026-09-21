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

function resolveRealPath(p: string): string {
  // Walk up to the deepest existing ancestor, realpath it, then re-append remaining segments.
  // This allows the function to work with not-yet-existing paths (create-safe) while
  // still seeing through junctions and symlinks.
  let current = p;
  const segments: string[] = [];

  // Walk up from candidate to find deepest existing ancestor
  while (current && !fs.existsSync(current)) {
    const parent = path.dirname(current);
    // Stop if we've reached a root or hit a cycle (dirname returns same path)
    if (parent === current) break;
    segments.unshift(path.basename(current));
    current = parent;
  }

  // If we've walked all the way to empty or nothing exists, just normalize
  if (!current || current === '.' || current === '') {
    return normalizePath(p);
  }

  // Try to realpath the existing ancestor (this resolves junctions/symlinks)
  // If it fails (e.g., drive doesn't exist), just normalize
  let realAncestor: string;
  try {
    realAncestor = fs.realpathSync.native(current);
  } catch {
    // Drive or path doesn't exist; just normalize the accumulated path
    realAncestor = current;
  }

  // Re-append remaining segments and normalize
  const reconstructed = segments.length > 0 ? path.join(realAncestor, ...segments) : realAncestor;
  return normalizePath(reconstructed);
}

export function assertWithinRoot(candidate: string, root: string): string {
  // Resolve root with realpathSync - workspace root must exist
  let resolvedRoot: string;
  try {
    resolvedRoot = fs.realpathSync.native(root);
  } catch {
    throw new Error(`Workspace root does not exist: ${root}`);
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

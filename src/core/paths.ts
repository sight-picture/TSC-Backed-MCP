import { posix } from 'node:path';
import * as fs from 'node:fs';
import * as path from 'node:path';

export class PathEscapeError extends Error {
  constructor(candidate: string, root: string) {
    super(`${candidate} is outside the workspace root ${root}`);
    this.name = 'PathEscapeError';
  }
}

export class WorkspaceRootResolutionError extends Error {
  constructor(root: string, code: string | undefined) {
    super(`Workspace root failed to resolve: ${root} (${code || 'unknown error'})`);
    this.name = 'WorkspaceRootResolutionError';
  }
}

/**
 * The root prefix of a slashed path, and everything after it.
 *
 * `posix.normalize` knows nothing about Windows roots: it eats one slash off a UNC path
 * (`//srv/share/x` -> `/srv/share/x`) and lets a leading `..` escape a drive root
 * (`C:/../x` -> `x`, turning an absolute path into a relative one). Splitting the root off
 * first lets `posix.normalize` do what it is good at -- collapsing `.`/`..` inside the tree --
 * while the root is preserved verbatim and traversal is clamped at it.
 *
 * `prefix` is `''` for a genuinely relative path; otherwise it always ends at the root boundary
 * (`//srv/share/`, `C:/`, `/`) except for the drive-relative form `C:` (`C:foo`), which is
 * relative to the drive's current directory and so must NOT clamp `..`. `rooted` is true exactly
 * when `prefix` is such a root boundary.
 */
function splitRoot(slashed: string): { prefix: string; rest: string; rooted: boolean } {
  const split = (prefix: string, rest: string) => ({
    prefix,
    rest,
    rooted: prefix !== '' && prefix.endsWith('/'),
  });

  // UNC: //server/share (both components required; a bare //server is not a root)
  const unc = /^\/\/([^/]+)\/([^/]+)(?:\/|$)/.exec(slashed);
  if (unc) return split(`//${unc[1]}/${unc[2]}/`, slashed.slice(unc[0].length));

  const drive = /^([a-zA-Z]:)(\/?)/.exec(slashed);
  // Drive-absolute (C:/...) roots and clamps; drive-relative (C:...) does not.
  if (drive) return split(drive[1]! + drive[2]!, slashed.slice(drive[0].length));

  if (slashed.startsWith('/')) return split('/', slashed.slice(1));
  return split('', slashed);
}

/** Normalize the below-root remainder, clamping leading `..` at the root as `path.win32.resolve` does. */
function normalizeBelowRoot(rest: string): string {
  const n = posix.normalize('/' + rest.replace(/^\/+/, ''));
  return n === '/' ? '' : n.slice(1);
}

export function normalizePath(p: string): string {
  const slashed = p.replace(/\\/g, '/');
  const { prefix, rest, rooted } = splitRoot(slashed);

  let norm: string;
  if (!rooted) {
    // Relative, or drive-relative (`C:foo`): `..` is meaningful, so do not clamp it.
    norm = prefix + (rest === '' ? '' : posix.normalize(rest));
    // Only the empty input reaches here empty (a drive-relative prefix is never ''); it means "here".
    if (norm === '') norm = '.';
  } else {
    // Rooted: the root is preserved verbatim and a bare root keeps its trailing slash.
    norm = prefix + normalizeBelowRoot(rest);
  }

  return norm.replace(/^([a-zA-Z]):/, (_m, d: string) => `${d.toUpperCase()}:`);
}

/**
 * The containing directory of a path, root-aware.
 *
 * `posix.dirname` returns `"C:"` for `C:/tsconfig.json` and drops the trailing slash of a UNC
 * root -- and a bare `"C:"` realpaths to the process cwd, which would silently re-root
 * containment (see `assertWithinRoot`). A path that IS a root is its own parent.
 */
export function parentDir(p: string): string {
  const n = normalizePath(p);
  const { prefix, rest, rooted } = splitRoot(n);
  if (!rooted) return posix.dirname(n);
  const below = rest.replace(/\/+$/, '');
  if (below === '') return prefix; // already a root
  const idx = below.lastIndexOf('/');
  return idx < 0 ? prefix : prefix + below.slice(0, idx);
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
    try {
      // lstat does not follow links, so a dangling symlink/junction "exists" here and is
      // caught by the realpath step below.
      fs.lstatSync(current);
      break;
    } catch {
      // Missing (ENOENT) or unstattable (ENOTDIR, EACCES, ...): treat as not-yet-existing and walk up.
      const parent = path.dirname(current);
      if (parent === current) break; // Hit filesystem root
      segments.unshift(path.basename(current));
      current = parent;
    }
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
    throw new WorkspaceRootResolutionError(root, (err as NodeJS.ErrnoException).code);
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

/**
 * The spellings a compiler may use for files under `root`: as given, and its realpath when the root
 * is reached through a junction/symlink. For presentation and ordering only: containment is decided
 * by `assertWithinRoot` alone. A root that does not exist has only its given spelling.
 */
export function rootSpellings(root: string): string[] {
  const given = normalizePath(root);
  let real: string;
  try {
    real = normalizePath(_realpathImpl(given));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    return [given];
  }
  return pathKey(real) === pathKey(given) ? [given] : [given, real];
}

/** `file` relative to the first of `roots` it is lexically under; undefined when under none. */
export function belowRoot(file: string, roots: readonly string[]): string | undefined {
  const f = normalizePath(file);
  const key = pathKey(f);
  for (const root of roots) {
    const prefix = normalizePath(root).replace(/\/+$/, '') + '/';
    if (key.startsWith(pathKey(prefix))) return f.slice(prefix.length);
  }
  return undefined;
}

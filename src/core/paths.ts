import { posix, win32 } from 'node:path';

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

export function assertWithinRoot(candidate: string, root: string): string {
  const c = normalizePath(candidate);
  const r = normalizePath(root);
  const ck = cmpKey(c);
  // Append a separator so a sibling sharing a prefix ('C:/root-evil' vs
  // 'C:/root') cannot pass a prefix check.
  const rk = cmpKey(r).replace(/\/+$/, '') + '/';
  if (ck !== cmpKey(r) && !ck.startsWith(rk)) throw new PathEscapeError(candidate, root);
  return c;
}

export const _win32 = win32; // kept for platform-specific tests

import { cpSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const VERSIONS = ['5.6.3', '5.9.3', '6.0.3'] as const;

/**
 * A scratch copy of a fixture INSIDE the matrix tree, so `typescript` resolves to that tree's compiler.
 * Every test file MUST pass its own `prefix`: `versions.test.ts` owns the default `.tmp-` and asserts no
 * `.tmp-*` dir is left behind, so another file sharing it collides when vitest runs files in parallel.
 */
export function matrixCopy(version: string, fixture: 'flat' | 'solution' | 'oop', scratch: string[], prefix = '.tmp-'): string {
  const tree = resolve('test/matrix', `ts-${version}`);
  const dir = mkdtempSync(join(tree, prefix));
  scratch.push(dir);
  cpSync(resolve('test/fixtures', fixture), dir, { recursive: true, filter: (s) => !s.includes('node_modules') });
  return dir;
}

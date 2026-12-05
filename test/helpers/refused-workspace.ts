import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { MIN_TS_VERSION } from '../../src/compiler/resolve-typescript.js';

export const REFUSED_TS_VERSION = '5.0.4';

export function createRefusedWorkspace(): { root: string; tsconfigPath: string } {
  assert.match(MIN_TS_VERSION, /^\d+\.\d+\.\d+$/, 'Expected a stable compiler floor');
  const floorParts = MIN_TS_VERSION.split('.');
  const firstDifference = REFUSED_TS_VERSION.split('.')
    .map((part, index) => Number(part) - Number(floorParts[index]))
    .find((difference) => difference !== 0);
  assert(firstDifference !== undefined && firstDifference < 0,
    `Fixture TypeScript ${REFUSED_TS_VERSION} must be below ${MIN_TS_VERSION}`);

  const fixtures = resolve('test/fixtures');
  const root = mkdtempSync(join(fixtures, '.tmp-refused-'));
  try {
    cpSync(join(fixtures, 'flat'), root, { recursive: true });
    const compiler = join(root, 'node_modules', 'typescript');
    mkdirSync(compiler, { recursive: true });
    writeFileSync(join(compiler, 'index.js'), `module.exports = { version: '${REFUSED_TS_VERSION}' };\n`);
    return { root, tsconfigPath: join(root, 'tsconfig.json') };
  } catch (error) {
    rmSync(root, { recursive: true, force: true });
    throw error;
  }
}

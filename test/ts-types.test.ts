import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { VERSIONS } from './helpers/matrix.js';

// The hand-written compiler types (src/compiler/ts-types.ts) are what `src` is checked against, and
// the real compiler is cast to them unchecked. test/types/ts-types.assert.ts holds them to the real
// declarations; here it is compiled once per supported TypeScript.
const scratch = mkdtempSync(join(tmpdir(), 'tsc-mcp-types-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const slashed = (p: string): string => resolve(p).replaceAll('\\', '/');

describe('src/compiler/ts-types.ts', () => {
  it.each(VERSIONS)('matches the declarations of TypeScript %s', (version) => {
    const real = slashed(`test/matrix/ts-${version}/node_modules/typescript/lib/typescript.d.ts`);
    const config = join(scratch, `tsconfig.${version}.json`);
    writeFileSync(
      config,
      JSON.stringify({ extends: slashed('test/types/tsconfig.json'), compilerOptions: { paths: { 'real-typescript': [real] } } }),
    );
    // the build compiler (the repo root's typescript), run over the matrix version's declarations
    const run = spawnSync(process.execPath, [resolve('node_modules/typescript/bin/tsc'), '-p', config, '--listFiles'], {
      encoding: 'utf8',
      timeout: 25_000,
    });
    const errors = run.stdout.split(/\r?\n/).filter((line) => /error TS\d+|^\s/.test(line));
    expect({ status: run.status, errors }).toEqual({ status: 0, errors: [] });
    // the run judged THIS version's declarations, not the config's editor default
    expect(run.stdout.replaceAll('\\', '/').toLowerCase()).toContain(real.toLowerCase());
  });

  it('every exported shape is held to a real declaration', () => {
    const declared = [...readFileSync('src/compiler/ts-types.ts', 'utf8').matchAll(/^export type (\w+)/gm)].map((m) => m[1]!);
    const checked = readFileSync('test/types/ts-types.assert.ts', 'utf8');
    const unchecked = declared.filter((name) => !new RegExp(`^  ${name}: real\\.|^  ${name}: typeof real;`, 'm').test(checked));
    expect(unchecked).toEqual(['TsCheckerInternal']);
  });
});

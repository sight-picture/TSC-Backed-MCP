import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { purgeStaleScratch } from './setup/global-build.js';

// A scratch dir leaked by a previous run must not outlive the next run's setup: one leak used to fail
// versions.test.ts's no-stray-dirs check on every later run.
let root: string;
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('purgeStaleScratch', () => {
  it('removes leaked fixture and matrix scratch dirs and keeps everything else', () => {
    root = mkdtempSync(join(tmpdir(), 'tsc-mcp-purge-'));
    const mk = (rel: string): string => {
      const p = join(root, rel);
      mkdirSync(p, { recursive: true });
      writeFileSync(join(p, 'f.ts'), 'export {};\n');
      return p;
    };
    const leaked = [mk('fixtures/.tmp-rn-abc123'), mk('matrix/ts-5.9.3/.tmp-XyZ123'), mk('matrix/ts-6.0.3/.rs-q1w2e3')];
    const kept = [mk('fixtures/flat/src'), mk('fixtures/node_modules/typescript'), mk('matrix/ts-5.9.3/src'), mk('matrix/ts-5.9.3/node_modules')];
    writeFileSync(join(root, 'fixtures/.tmp-not-a-dir'), '');

    const purged = purgeStaleScratch(pathToFileURL(`${root}/`));

    expect(purged.sort()).toEqual([...leaked].sort());
    for (const p of leaked) expect(existsSync(p), p).toBe(false);
    for (const p of kept) expect(existsSync(p), p).toBe(true);
    expect(existsSync(join(root, 'fixtures/.tmp-not-a-dir'))).toBe(true);
  });

  it('tolerates absent trees (a fresh clone before the matrix is installed)', () => {
    root = mkdtempSync(join(tmpdir(), 'tsc-mcp-purge-'));
    expect(purgeStaleScratch(pathToFileURL(`${root}/`))).toEqual([]);
  });
});

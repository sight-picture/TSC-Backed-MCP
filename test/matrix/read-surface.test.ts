import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { resolveTypeScript } from '../../src/compiler/resolve-typescript.js';
import { buildKindNamer } from '../../src/core/syntax-kind-names.js';
import { Runtime } from '../../src/host/runtime.js';
import { Supervisor } from '../../src/host/supervisor.js';
import { createApplyIo } from '../../src/tools/apply-io.js';
import { CONTRACTS } from '../tool-contracts.js';
import { VERSIONS, matrixCopy } from '../helpers/matrix.js';

const scratch: string[] = [];
afterAll(() => {
  for (const d of scratch.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe.each(VERSIONS)('read surface on TypeScript %s', (version) => {
  const tree = resolve('test/matrix', `ts-${version}`);
  let dir: string;
  let rt: Runtime;

  beforeAll(async () => {
    // Not skipIf: a matrix that silently skips proves nothing. globalSetup installs the trees.
    expect(existsSync(join(tree, 'node_modules', 'typescript')), `run "npm run matrix:install" (${tree})`).toBe(true);
    dir = matrixCopy(version, 'oop', scratch, '.rs-');
    rt = new Runtime(createApplyIo);
    const loaded = await rt.load(join(dir, 'tsconfig.json'));
    expect(loaded.version).toBe(version);
  }, 120_000);
  afterAll(() => rt?.dispose());

  it.each(CONTRACTS.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    const result = await c.tool.run(rt, c.args(dir));
    c.check(result, dir);
  });

  it('SyntaxKind names are canonical on this compiler', () => {
    const kind = (resolveTypeScript(tree).ts as { SyntaxKind: Record<string, number> }).SyntaxKind;
    const name = buildKindNamer(kind);
    // Declaration-order-dependent aliases: a plain reverse lookup names these First*/Last* or a sibling.
    expect(name(kind.EqualsToken!)).toBe('EqualsToken');
    expect(name(kind.BreakKeyword!)).toBe('BreakKeyword');
    expect(name(kind.ImportAttributes!)).toBe('ImportAttributes');
    expect(name(kind.JSDoc!)).toBe('JSDoc');
    expect(name(kind.Identifier!)).toBe('Identifier');
    expect(name(kind.SourceFile!)).toBe('SourceFile');
  });

  it('a spelling error offers the spelling code fix on this compiler', async () => {
    const copy = matrixCopy(version, 'oop', scratch, '.rs-');
    writeFileSync(join(copy, 'src/typo.ts'), 'export const greeting = 1;\nexport const y = greetin;\n');
    const sup = new Supervisor();
    try {
      await sup.spawn('ws_1', join(copy, 'tsconfig.json'));
      const r = (await sup.request('ws_1', { kind: 'diagnosticDetails', file: join(copy, 'src/typo.ts'), line: 2, code: 2552 })) as {
        fixes: { fixName: string }[];
      };
      expect(r.fixes.map((f) => f.fixName)).toEqual(['spelling']);
    } finally {
      sup.killAll();
    }
  }, 60_000);
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { resolveTypeScript } from '../../src/compiler/resolve-typescript.js';
import { buildKindNamer } from '../../src/core/syntax-kind-names.js';
import { Runtime } from '../../src/host/runtime.js';
import { Supervisor } from '../../src/host/supervisor.js';
import { createApplyIo } from '../../src/tools/apply-io.js';
import { SPINE_TOOLS } from '../../src/tools/catalog.js';
import { CONTRACTS } from '../tool-contracts.js';
import { VERSIONS, matrixCopy } from '../helpers/matrix.js';

const scratch: string[] = [];
afterAll(() => {
  for (const d of scratch.splice(0)) rmSync(d, { recursive: true, force: true });
});

// Every registered tool is either a row in CONTRACTS or listed here with the reason it is not
// table-driven. A new tool with neither fails the guard below, so the table cannot silently lag the surface.
const NOT_TABLE_DRIVEN: Readonly<Record<string, string>> = {
  server_info: 'reports the server itself, no compiler involved',
  workspace_load: 'session setup: the per-version runner loads the workspace itself (asserted via loaded.version)',
  workspace_list: 'lists sessions, no compiler answer to pin',
  workspace_close: 'session teardown: the runner disposes the runtime',
  rename_apply: 'writer: staged-edit round trip is covered by test/matrix/versions.test.ts',
  apply_with_verify: 'writer: covered by test/apply-*.test.ts',
  revert_last_apply: 'writer: revert byte-for-byte covered by test/matrix/versions.test.ts',
  revert_apply_by_sequence: 'writer: covered by test/undo-store.test.ts and test/apply-*.test.ts',
};

describe('contract table coverage', () => {
  const contracted = new Set(CONTRACTS.map((c) => c.tool.name));

  it('every registered tool has a contract row or a stated exemption', () => {
    const uncovered = SPINE_TOOLS.map((t) => t.name).filter((n) => !contracted.has(n) && !(n in NOT_TABLE_DRIVEN));
    expect(uncovered, 'add a CONTRACTS row (test/tool-contracts.ts) or a NOT_TABLE_DRIVEN entry with a reason').toEqual([]);
  });

  it('exemptions name real tools that have no row', () => {
    const registered = new Set(SPINE_TOOLS.map((t) => t.name));
    for (const name of Object.keys(NOT_TABLE_DRIVEN)) {
      expect(registered.has(name), `${name} is exempted but not registered`).toBe(true);
      expect(contracted.has(name), `${name} has a row AND an exemption`).toBe(false);
    }
  });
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

  // Generous timeout: the first row pays the cold worker start on a compiler tree.
  it.each(CONTRACTS.map((c) => [c.name, c] as const))(
    '%s',
    async (_name, c) => {
      if (c.throws === undefined) {
        c.check(await c.tool.run(rt, c.args(dir)), dir, version);
        return;
      }
      const error: unknown = await Promise.resolve(c.tool.run(rt, c.args(dir))).then(
        () => undefined,
        (e: unknown) => e,
      );
      expect(error, `${c.tool.name} should have been rejected with ${c.throws}`).toBeDefined();
      expect(error).toMatchObject({ code: c.throws });
      c.check(error, dir, version);
    },
    60_000,
  );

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

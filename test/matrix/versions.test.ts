import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Supervisor } from '../../src/host/supervisor.js';
import { EditStore } from '../../src/host/edit-store.js';
import { commitEdit, revertLastEdit, type ApplyDeps } from '../../src/host/apply.js';
import { createApplyIo } from '../../src/tools/apply-io.js';
import { renamePreview } from '../../src/tools/rename.js';
import { resolveTypeScript } from '../../src/compiler/resolve-typescript.js';
import { buildProjects } from '../../src/compiler/project.js';
import { normalizePath } from '../../src/core/paths.js';

const VERSIONS = ['5.6.3', '5.9.3', '6.0.3'] as const;
const scratch: string[] = [];
let sup: Supervisor;
afterEach(() => {
  sup?.killAll();
  for (const d of scratch.splice(0)) rmSync(d, { recursive: true, force: true });
});

// A scratch copy of a fixture INSIDE the matrix tree, so `typescript` resolves to that tree's compiler.
function work(version: string, fixture: 'flat' | 'solution'): string {
  const tree = resolve('test/matrix', `ts-${version}`);
  const dir = mkdtempSync(join(tree, '.tmp-'));
  scratch.push(dir);
  cpSync(resolve('test/fixtures', fixture), dir, { recursive: true, filter: (s) => !s.includes('node_modules') });
  return dir;
}

describe.each(VERSIONS)('TypeScript %s', (version) => {
  const tree = resolve('test/matrix', `ts-${version}`);

  beforeAll(() => {
    // Not skipIf: a matrix that silently skips proves nothing. globalSetup installs the trees.
    expect(existsSync(join(tree, 'node_modules', 'typescript')), `run "npm run matrix:install" (${tree})`).toBe(true);
  });

  it('resolves exactly that version from the workspace, not the repo-root TS 7', () => {
    const r = resolveTypeScript(tree);
    expect(r.version).toBe(version);
    expect(r.resolvedFrom.replace(/\\/g, '/')).toContain(`/ts-${version}/node_modules/typescript/`);
  });

  it('answers document_symbols, find_references and goto_definition', async () => {
    sup = new Supervisor();
    const init = await sup.spawn('ws_1', join(tree, 'tsconfig.json'));
    expect(init.version).toBe(version);
    const file = join(tree, 'src/index.ts');
    const text = readFileSync(file, 'utf8');
    const syms = (await sup.request('ws_1', { kind: 'documentSymbols', file })) as { symbols: { name: string }[] };
    expect(syms.symbols.map((s) => s.name)).toContain('greet');
    const refs = (await sup.request('ws_1', { kind: 'findReferences', file, position: text.indexOf('greet') })) as {
      total: number;
    };
    expect(refs.total).toBe(2);
    const def = (await sup.request('ws_1', { kind: 'gotoDefinition', file, position: text.indexOf("greet('world')") })) as {
      items: { start: number }[];
    };
    expect(def.items.map((i) => i.start)).toEqual([text.indexOf('greet(')]);
  });

  it('renames end to end: preview, apply (incl. shorthand + import alias, compiles clean), revert byte-for-byte', async () => {
    const dir = work(version, 'flat');
    const index = join(dir, 'src/index.ts');
    const other = join(dir, 'src/other.ts');
    writeFileSync(other, "import { greet } from './index';\nexport const o = { greet };\nexport const s: string = greet('a');\n");
    const originals = new Map([index, other].map((f) => [f, readFileSync(f)]));

    sup = new Supervisor();
    await sup.spawn('ws_1', join(dir, 'tsconfig.json'));
    const deps: ApplyDeps = { workspaceId: 'ws_1', supervisor: sup, store: new EditStore('ws_1'), io: createApplyIo(dir) };
    const p = await renamePreview(deps, {
      file: index,
      position: readFileSync(index, 'utf8').indexOf('greet'),
      newName: 'salute',
    });
    expect(p.affectedFiles.length).toBe(2);
    await commitEdit(deps, p.editId);

    // The object key survives the rename ({ greet } -> { greet: salute }) and everything still type-checks.
    expect(readFileSync(other, 'utf8')).toContain('{ greet: salute }');
    const project = buildProjects(resolveTypeScript(dir).ts, join(dir, 'tsconfig.json'))[0]!;
    for (const f of [index, other]) {
      expect(project.getLanguageService().getSemanticDiagnostics(normalizePath(f))).toEqual([]);
    }

    await revertLastEdit(deps);
    for (const [f, bytes] of originals) expect(readFileSync(f).equals(bytes)).toBe(true);
  });

  it('resolves an @/* path alias in a solution-style workspace (two of four real targets use this shape)', () => {
    const dir = work(version, 'solution');
    const ts = resolveTypeScript(dir).ts;
    const app = buildProjects(ts, join(dir, 'tsconfig.json')).find((p) => p.node.path.endsWith('tsconfig.app.json'))!;
    const diags = app.getLanguageService().getSemanticDiagnostics(normalizePath(join(dir, 'src/aliased.ts')));
    expect(diags.map((d: { code: number }) => d.code)).toEqual([]);
  });
});

describe('TypeScript 7.x (the native Go port) is refused', () => {
  it('spawning a workspace whose resolvable typescript is 7.x fails with the supported range named', async () => {
    sup = new Supervisor();
    // The repo root's own devDependency is typescript@7.0.2.
    await expect(sup.spawn('ws_7', resolve('tsconfig.json'))).rejects.toThrowError(/supported range is >=5\.6\.0 <7\.0\.0; found 7\./);
    await expect(sup.request('ws_7', { kind: 'ping' })).rejects.toThrowError(/not loaded/);
  });

  it('the matrix trees contain no stray scratch dirs after a run', () => {
    for (const v of VERSIONS) {
      const leftovers = readdirSync(resolve('test/matrix', `ts-${v}`)).filter((n) => n.startsWith('.tmp-'));
      expect(leftovers).toEqual([]);
    }
  });
});

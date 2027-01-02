import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Runtime } from '../src/host/runtime.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { resolveTypeScript } from '../src/compiler/resolve-typescript.js';
import { buildProjects, projectsSeeing } from '../src/compiler/project.js';
import { initState, refreshProjects } from '../src/worker/context.js';
import { normalizePath } from '../src/core/paths.js';

// C1: the file set is NOT frozen at workspace_load. Files created (or deleted) afterwards must be
// visible to project-wide requests, or a rename leaves a broken build without saying so.
let root: string;
let rt: Runtime;
let ws: string;
const idx = () => join(root, 'src/index.ts');
const created = () => join(root, 'src/created.ts');
const pos = (file: string, needle: string) => readFileSync(file, 'utf8').indexOf(needle);
const USES = "import { greet } from './index';\nexport const later: string = greet('late');\n";

beforeEach(async () => {
  root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-rf-'));
  cpSync(resolve('test/fixtures/flat'), root, { recursive: true });
  delete process.env.TS_MCP_READONLY;
  rt = new Runtime(createApplyIo);
  ws = (await rt.load(join(root, 'tsconfig.json'))).workspaceId;
  // materialize the LanguageService BEFORE the file exists, so a frozen file list is observable
  await rt.query('findReferences', { workspaceId: ws, file: idx(), position: pos(idx(), 'greet') });
});
afterEach(() => {
  rt.dispose();
  rmSync(root, { recursive: true, force: true });
});

describe('C1: files created after workspace_load', () => {
  it('evicted negatives follow same-stat imports, resolution lookups and config refresh', () => {
    const config = join(root, 'tsconfig.json');
    const base = join(root, 'base.json');
    const pkg = join(root, 'node_modules/pkg');
    mkdirSync(pkg, { recursive: true });
    const manifest = join(pkg, 'package.json');
    const write = (path: string, body: string) => {
      writeFileSync(path, body);
      utimesSync(path, 1000, 1000);
    };
    write(config, JSON.stringify({ extends: './base.json', files: ['src/index.ts'] }));
    const options = { noLib: true, moduleResolution: 'Bundler', module: 'ESNext' };
    write(base, JSON.stringify({ compilerOptions: options }));
    const a = join(pkg, 'a.d.ts');
    const b = join(pkg, 'b.d.ts');
    const missing = join(root, 'later.d.ts');
    const shadow = join(root, 'later.ts');
    for (const f of [a, b]) write(f, 'export {};');
    write(manifest, JSON.stringify({ types: './a.d.ts' }));
    const imports = "import 'pkg'; import '../later';";
    write(idx(), ' '.repeat(imports.length));
    const solution = join(root, 'solution.json');
    write(solution, JSON.stringify({ files: [], references: [{ path: './tsconfig.json' }, { path: './second.json' }] }));
    write(join(root, 'second.json'), JSON.stringify({ files: ['second.ts'], compilerOptions: { noLib: true } }));
    write(join(root, 'second.ts'), 'export {};');
    const state = initState(solution, 'refresh');
    state.maxMaterialized = 1;
    const check = (target: string, expected: boolean) => {
      const ps = refreshProjects(state).projects;
      expect(ps).toHaveLength(2);
      expect(projectsSeeing(ps, target)).toEqual(expected ? [ps[0]] : []);
      ps[0]!.evict();
    };
    check(a, false);
    const use = state.projects![0]!.lastUsed;
    check(a, false);
    expect(state.projects![0]!.lastUsed).toBe(use);
    write(idx(), imports);
    check(a, true);
    check(missing, false);
    write(missing, 'export {};');
    check(missing, true);
    write(shadow, 'export {};');
    check(missing, false);
    check(shadow, true);
    rmSync(shadow);
    check(missing, true);
    write(manifest, JSON.stringify({ types: './b.d.ts' }));
    check(b, true);
    write(manifest, JSON.stringify({ types: './b.d.ts', exports: './a.d.ts' }));
    check(a, true);
    write(idx(), '');
    check(missing, false);
    write(idx(), imports);
    check(missing, true);
    write(base, JSON.stringify({ compilerOptions: { ...options, noResolve: true } }));
    check(a, false);
    write(config, JSON.stringify({ extends: './base.json', files: ['src/index.ts', 'node_modules/pkg/a.d.ts'] }));
    check(a, true);
  });
  it('find_references finds a use in a file created after load', async () => {
    writeFileSync(created(), USES);
    const r = (await rt.query<{ items: { file: string }[]; total: number }>('findReferences', {
      workspaceId: ws, file: idx(), position: pos(idx(), 'greet'),
    })).result;
    expect(r.items.map((i) => i.file)).toContain(normalizePath(created()));
  });

  it('document_symbols works on a just-created file (NoOwner -> refresh -> retry)', async () => {
    writeFileSync(created(), 'export const brandNew = 1;\n');
    const r = (await rt.query<{ symbols: { name: string }[] }>('documentSymbols', { workspaceId: ws, file: created() })).result;
    expect(r.symbols.map((s) => s.name)).toContain('brandNew');
  });

  it('goto_definition works on a just-created file', async () => {
    writeFileSync(created(), USES);
    const r = (await rt.query<{ items: { file: string }[] }>('gotoDefinition', {
      workspaceId: ws, file: created(), position: pos(created(), "greet('late')"),
    })).result;
    expect(r.items.map((i) => i.file)).toEqual([normalizePath(idx())]);
  });

  it('rename_preview includes the new file and the applied rename leaves it compiling', async () => {
    writeFileSync(created(), USES);
    const p = await rt.renamePreview({ workspaceId: ws, file: idx(), position: pos(idx(), 'greet'), newName: 'salute' });
    expect(p.affectedFiles).toContain(normalizePath(created()));
    await rt.renameApply({ workspaceId: ws, editId: p.editId });
    const ts = resolveTypeScript(root).ts;
    const project = buildProjects(ts, join(root, 'tsconfig.json'))[0]!;
    for (const f of [idx(), created()]) {
      expect(project.getLanguageService().getSemanticDiagnostics(normalizePath(f))).toEqual([]);
    }
    expect(readFileSync(created(), 'utf8')).toContain('salute');
  });

  it('a file deleted after load does not crash refresh and drops out of the answer', async () => {
    writeFileSync(created(), USES);
    await rt.query('findReferences', { workspaceId: ws, file: idx(), position: pos(idx(), 'greet') });
    rmSync(created());
    const r = (await rt.query<{ items: { file: string }[] }>('findReferences', {
      workspaceId: ws, file: idx(), position: pos(idx(), 'greet'),
    })).result;
    expect(r.items.map((i) => i.file)).not.toContain(normalizePath(created()));
    expect(r.items.length).toBeGreaterThan(0);
    await expect(rt.query('documentSymbols', { workspaceId: ws, file: created() })).rejects.toThrowError(/file not found: /);
  });
});

describe('C1: workspace_load again reloads the project graph', () => {
  it('a newly referenced project appears on a repeat load', async () => {
    const sol = mkdtempSync(join(resolve('test/fixtures'), '.tmp-rf-'));
    try {
      cpSync(resolve('test/fixtures/solution'), sol, { recursive: true });
      const cfg = join(sol, 'tsconfig.json');
      const first = await rt.load(cfg);
      expect(first.projects).toHaveLength(2);
      writeFileSync(join(sol, 'extra.ts'), 'export const extra = 1;\n');
      writeFileSync(
        join(sol, 'tsconfig.extra.json'),
        '{ "compilerOptions": { "strict": true, "composite": true, "noEmit": true }, "include": ["extra.ts"] }',
      );
      writeFileSync(
        cfg,
        '{ "files": [], "references": [{ "path": "./tsconfig.app.json" }, { "path": "./tsconfig.node.json" }, { "path": "./tsconfig.extra.json" }] }',
      );
      const again = await rt.load(cfg);
      expect(again.workspaceId).toBe(first.workspaceId);
      expect(again.projects).toHaveLength(3);
      writeFileSync(cfg, readFileSync(resolve('test/fixtures/solution/tsconfig.json')));
      expect((await rt.load(cfg)).projects).toHaveLength(2);
    } finally {
      rmSync(sol, { recursive: true, force: true });
    }
  });
});

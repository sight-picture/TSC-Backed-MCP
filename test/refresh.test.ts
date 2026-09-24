import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Runtime } from '../src/host/runtime.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { resolveTypeScript } from '../src/compiler/resolve-typescript.js';
import { buildProjects } from '../src/compiler/project.js';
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
    } finally {
      rmSync(sol, { recursive: true, force: true });
    }
  });
});

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Runtime } from '../src/host/runtime.js';
import { EditStore } from '../src/host/edit-store.js';
import { commitEdit, stagePreview, type ApplyDeps } from '../src/host/apply.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { hashContent } from '../src/core/hash.js';
import type { EditPreview } from '../src/core/types.js';

// C2: rename_apply reports what the edit did to the diagnostics of the files it wrote.
let root: string;
let rt: Runtime;
let ws: string;
const idx = () => join(root, 'src/index.ts');
const pos = (needle: string) => readFileSync(idx(), 'utf8').indexOf(needle);

beforeEach(async () => {
  root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-ad-'));
  cpSync(resolve('test/fixtures/flat'), root, { recursive: true });
  delete process.env.TS_MCP_READONLY;
  rt = new Runtime(createApplyIo);
  ws = (await rt.load(join(root, 'tsconfig.json'))).workspaceId;
});
afterEach(() => {
  rt.dispose();
  rmSync(root, { recursive: true, force: true });
});

const rename = (needle: string, newName: string) =>
  rt.renamePreview({ workspaceId: ws, file: idx(), position: pos(needle), newName });

describe('C2: diagnosticsDelta on apply', () => {
  it('a clean rename reports an empty delta', async () => {
    const p = await rename('greet', 'salute');
    const r = await rt.renameApply({ workspaceId: ws, editId: p.editId });
    expect(r.diagnosticsDelta).toEqual({ added: [], removed: [] });
    expect(r.warnings).toEqual([]);
  });

  it('a rename that collides with an existing binding succeeds on disk but reports the new errors', async () => {
    const p = await rename('greet', 'greeting'); // `greeting` already exists in the fixture
    const r = await rt.renameApply({ workspaceId: ws, editId: p.editId });
    expect(readFileSync(idx(), 'utf8')).toContain('export function greeting(');
    expect(r.diagnosticsDelta?.added.length).toBeGreaterThan(0);
    expect(r.diagnosticsDelta?.added.some((d) => /duplicate identifier|redeclare/i.test(d.message))).toBe(true);
    expect(r.diagnosticsDelta?.removed).toEqual([]);
  });

  it('errors that were already there, merely shifted by a longer name, are neither added nor removed', async () => {
    writeFileSync(idx(), readFileSync(idx(), 'utf8') + "export const broken: number = 'x';\n");
    const p = await rename('greet', 'salutation');
    expect(p.diagnosticsBefore.some((d) => /not assignable/.test(d.message))).toBe(true);
    const r = await rt.renameApply({ workspaceId: ws, editId: p.editId });
    expect(r.diagnosticsDelta).toEqual({ added: [], removed: [] });
  });

  it('a rename that fixes an error reports it as removed', async () => {
    // `greet` is declared twice-ish? Simpler: a reference to a not-yet-existing name is an error
    // that renaming the declaration to that name resolves.
    writeFileSync(idx(), readFileSync(idx(), 'utf8') + "export const use = missingName('x');\n");
    const p = await rename('greet', 'missingName');
    const r = await rt.renameApply({ workspaceId: ws, editId: p.editId });
    expect(r.diagnosticsDelta?.removed.some((d) => /missingName/.test(d.message))).toBe(true);
  });

  it('added entries carry the 1-based line/character of the redeclared name', async () => {
    const p = await rename('greet', 'greeting');
    const r = await rt.renameApply({ workspaceId: ws, editId: p.editId });
    const lines = readFileSync(idx(), 'utf8').split('\n');
    const added = r.diagnosticsDelta?.added ?? [];
    expect(added.length).toBeGreaterThan(0);
    for (const d of added) {
      expect(d.line, JSON.stringify(d)).toBeGreaterThanOrEqual(1);
      expect(d.character, JSON.stringify(d)).toBeGreaterThanOrEqual(1);
      expect(lines[d.line! - 1]!.slice(d.character! - 1), JSON.stringify(d)).toMatch(/^greeting\b/);
    }
  });

  it('the delta is part of what the tool layer serialises', async () => {
    const p = await rename('greet', 'greeting');
    const r = await rt.renameApply({ workspaceId: ws, editId: p.editId });
    expect(JSON.parse(JSON.stringify(r)).diagnosticsDelta.added.length).toBeGreaterThan(0);
  });
});

describe('C2: a failing diagnostics query never turns a successful apply into an error', () => {
  it('returns the apply result with diagnosticsDelta null and a warning', async () => {
    const p = await rename('greet', 'salute');
    const flaky = {
      request: (id: string, req: Record<string, unknown>) =>
        req.kind === 'diagnostics'
          ? Promise.reject(new Error('worker went away'))
          : rt.supervisor.request(id, req),
    };
    const store = new EditStore(ws);
    stagePreview({ workspaceId: ws, supervisor: flaky as never, store, io: createApplyIo(root) }, p);
    const deps: ApplyDeps = { workspaceId: ws, supervisor: flaky as never, store, io: createApplyIo(root) };
    const r = await commitEdit(deps, p.editId);
    expect(readFileSync(idx(), 'utf8')).toContain('export function salute(');
    expect(r.diagnosticsDelta).toBeNull();
    expect(r.warnings.join(' ')).toMatch(/diagnostics.*worker went away/s);
    expect(r.sequence).toBe(1);
  });
});

describe('C2: EditStore hands back the preview-time diagnostics', () => {
  it('commit returns diagnosticsBefore from the staged preview (the editId is consumed by then)', () => {
    const files: Record<string, string> = { 'a.ts': 'abc' };
    const diag = { file: 'a.ts', code: 1, message: 'boom', start: 0 };
    const p: EditPreview = {
      editId: 'e1',
      workspaceId: 'ws_1',
      fileChanges: [{ fileName: 'a.ts', textChanges: [{ span: { start: 0, length: 1 }, newText: 'Z' }] }],
      diff: '',
      affectedFiles: ['a.ts'],
      preconditions: { 'a.ts': hashContent('abc') },
      diagnosticsBefore: [diag],
    };
    const store = new EditStore('ws_1');
    store.stage(p);
    const r = store.commit('e1', { read: (f) => files[f]!, write: (f, c) => void (files[f] = c) });
    expect(r.diagnosticsBefore).toEqual([diag]);
  });
});

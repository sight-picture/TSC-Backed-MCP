import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Runtime } from '../src/host/runtime.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { renamePreviewTool, summarizePreview } from '../src/tools/rename.js';
import { normalizePath } from '../src/core/paths.js';
import { InvalidArgumentError } from '../src/core/request-errors.js';

// I2: the rename_preview TOOL result is a summary (bounded); the full edit stays staged server-side.
let root: string;
let rt: Runtime;
let ws: string;
const idx = () => join(root, 'src/index.ts');
const N = 12;
const user = (i: number) => join(root, `src/u${i}.ts`);
const pos = () => readFileSync(idx(), 'utf8').indexOf('greet');

async function preview(extra: { cap?: number; diffLimit?: number } = {}): Promise<any> {
  return renamePreviewTool.run(rt, { workspaceId: ws, file: idx(), line: 1, text: 'greet', newName: 'salute', ...extra });
}

beforeEach(async () => {
  root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-sm-'));
  cpSync(resolve('test/fixtures/flat'), root, { recursive: true });
  for (let i = 0; i < N; i++) {
    writeFileSync(user(i), `import { greet } from './index';\nexport const v${i}: string = greet('x${i}');\n`);
  }
  delete process.env.TS_MCP_READONLY;
  rt = new Runtime(createApplyIo);
  ws = (await rt.load(join(root, 'tsconfig.json'))).workspaceId;
});
afterEach(() => {
  rt.dispose();
  rmSync(root, { recursive: true, force: true });
});

describe('rename_preview tool result is a summary (I2)', () => {
  it('reports true totals and truncated=true beyond the cap, yet rename_apply on that editId applies EVERY file', async () => {
    const s = await preview({ cap: 3 });
    expect(s.totalFiles).toBe(N + 1); // index.ts + the users
    expect(s.files).toHaveLength(3);
    expect(s.truncated).toBe(true);
    expect(s.totalLocations).toBeGreaterThanOrEqual(2 * N + 2);
    expect(s.workspaceId).toBe(ws);
    expect(s.files[0]).toEqual({ fileName: expect.any(String), changes: expect.any(Number) });
    // the summary carries no per-edit payload
    expect(s).not.toHaveProperty('fileChanges');
    expect(s).not.toHaveProperty('preconditions');

    const applied = await rt.renameApply({ workspaceId: ws, editId: s.editId });
    expect(applied.files).toHaveLength(N + 1);
    for (let i = 0; i < N; i++) {
      const text = readFileSync(user(i), 'utf8');
      expect(text, `u${i}.ts`).toContain('salute');
    }
    expect(readFileSync(idx(), 'utf8')).toContain('export function salute(');
    expect(applied.files).toContain(normalizePath(user(N - 1)));
  });

  it('a small preview is not truncated and lists every file with its change count', async () => {
    const s = await preview();
    expect(s.truncated).toBe(false);
    expect(s.files).toHaveLength(N + 1);
    const full = await rt.renamePreview({ workspaceId: ws, file: idx(), position: pos(), newName: 'salute' });
    const relative = (f: string) => normalizePath(f).slice(normalizePath(root).length + 1);
    expect(s.files.map((f: { fileName: string }) => f.fileName).sort()).toEqual(full.affectedFiles.map(relative).sort());
    expect(s.totalLocations).toBe(full.fileChanges.reduce((n, fc) => n + fc.textChanges.length, 0));
    expect(s.diagnosticsBeforeCount).toBe(full.diagnosticsBefore.length);
    // small diff: returned whole; identical to the staged one except that file headers are relative
    expect(s.diffTruncated).toBe(false);
    const absRoot = normalizePath(root) + '/';
    expect(s.diff).toBe(full.diff.replaceAll(absRoot, ''));
    expect(s.diffChars).toBe(s.diff.length);
  });

  it('names files workspace-relative in the diff headers, while apply still writes the staged edit', async () => {
    const s = await preview();
    const absRoot = normalizePath(root);
    expect(s.diff).not.toContain(absRoot);
    expect(s.diff).toContain('Index: src/index.ts\n');
    expect(s.diff).toContain('--- src/index.ts\n+++ src/index.ts\n');
    // the staged edit keeps absolute paths: apply is unchanged
    const applied = await rt.renameApply({ workspaceId: ws, editId: s.editId });
    expect(applied.files).toContain(normalizePath(idx()));
    expect(readFileSync(idx(), 'utf8')).toContain('export function salute(');
  });

  it('rewrites only header lines: a hunk body line starting with "--- " is left verbatim', () => {
    const abs = '/ws/src/a.ts';
    const diff =
      `Index: ${abs}\n${'='.repeat(67)}\n--- ${abs}\n+++ ${abs}\n@@ -1,2 +1,2 @@\n--- ${abs}\n+++ ${abs}\n b\n`;
    const s = summarizePreview(
      {
        editId: 'e',
        workspaceId: 'w',
        fileChanges: [{ fileName: abs, textChanges: [] }],
        diff,
        affectedFiles: [abs],
        preconditions: {},
        diagnosticsBefore: [],
      },
      // a stand-in relativizer: the real one realpaths the root, which must exist
      { rel: (f) => (f.startsWith('/ws/') ? { path: f.slice(4), external: false } : { path: f, external: true }) },
    );
    expect(s.diff).toBe(
      `Index: src/a.ts\n${'='.repeat(67)}\n--- src/a.ts\n+++ src/a.ts\n@@ -1,2 +1,2 @@\n--- ${abs}\n+++ ${abs}\n b\n`,
    );
    expect(s.diffChars).toBe(s.diff.length);
  });

  it('never ends a truncated diff in half a surrogate pair, and measures in diffLimit units', () => {
    // '😀' is one surrogate pair (2 UTF-16 chars, 4 UTF-8 bytes): a 5-char limit lands between its halves.
    const diff = 'abcd😀efgh';
    const make = (diffLimit: number) =>
      summarizePreview(
        {
          editId: 'e',
          workspaceId: 'w',
          fileChanges: [],
          diff,
          affectedFiles: [],
          preconditions: {},
          diagnosticsBefore: [],
        },
        { diffLimit },
      );
    const straddling = make(5);
    expect(straddling.diff).toBe('abcd');
    expect(straddling.diffTruncated).toBe(true);
    expect(straddling.diffChars).toBe(diff.length); // 10 UTF-16 chars, not 12 UTF-8 bytes
    expect(make(6).diff).toBe('abcd😀');
    expect(make(0).diff).toBe('');
    expect(make(10)).toMatchObject({ diff, diffTruncated: false, diffChars: 10 });
  });

  it.each([-1, 1.5, Number.NaN])('refuses diffLimit %s with the named invalid-argument error', (diffLimit) => {
    const staged = {
      editId: 'e',
      workspaceId: 'w',
      fileChanges: [],
      diff: '',
      affectedFiles: [],
      preconditions: {},
      diagnosticsBefore: [],
    };
    expect(() => summarizePreview(staged, { diffLimit })).toThrowError(InvalidArgumentError);
  });

  it('flags a truncated diff and reports its true size', async () => {
    const s = await preview({ diffLimit: 200 });
    expect(s.diffTruncated).toBe(true);
    expect(s.diff).toHaveLength(200);
    expect(s.diffChars).toBeGreaterThan(200);
    // truncating the diff never truncates what apply does
    const applied = await rt.renameApply({ workspaceId: ws, editId: s.editId });
    expect(applied.files).toHaveLength(N + 1);
  });

  it('the descriptor declares the optional cap and diffLimit inputs', () => {
    expect(Object.keys(renamePreviewTool.inputSchema)).toEqual(
      expect.arrayContaining(['workspaceId', 'file', 'line', 'text', 'newName', 'cap', 'diffLimit']),
    );
  });
});

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EditStore, PartialWriteError } from '../src/host/edit-store.js';
import { commitEdit, type ApplyDeps } from '../src/host/apply.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { hashContent } from '../src/core/hash.js';
import { normalizePath } from '../src/core/paths.js';
import type { EditPreview } from '../src/core/types.js';

// Injected-failure test (design l.368) against the REAL FileWriter: the third of three files is
// read-only on disk, so its write genuinely fails, and the whole tree must come back.
let root: string;
const requests: Record<string, unknown>[] = [];
let deps: ApplyDeps;
const f = (n: string) => normalizePath(join(root, n));

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'af-'));
  for (const n of ['a.ts', 'b.ts', 'c.ts']) writeFileSync(join(root, n), `export const ${n[0]} = 1;\r\n`);
  requests.length = 0;
  deps = {
    workspaceId: 'ws_1',
    supervisor: {
      request: async (_id: string, req: Record<string, unknown>) => {
        requests.push(req);
        return (req.kind === 'diagnostics' ? { diagnostics: [] } : {}) as never;
      },
    },
    store: new EditStore('ws_1'),
    io: createApplyIo(root),
  };
});
afterEach(() => {
  try {
    chmodSync(join(root, 'c.ts'), 0o666);
  } catch {
    /* already removed */
  }
  rmSync(root, { recursive: true, force: true });
});

function preview(): EditPreview {
  const names = ['a.ts', 'b.ts', 'c.ts'];
  return {
    editId: 'e1',
    workspaceId: 'ws_1',
    fileChanges: names.map((n) => ({ fileName: f(n), textChanges: [{ span: { start: 17, length: 1 }, newText: '2' }] })),
    diff: '',
    affectedFiles: names.map(f),
    preconditions: Object.fromEntries(names.map((n) => [f(n), hashContent(readFileSync(join(root, n), 'utf8'))])),
    diagnosticsBefore: [],
  };
}

describe('apply with a genuinely failing write (real FileWriter)', () => {
  it('all-succeed baseline: three files edited, worker told about all three', async () => {
    deps.store.stage(preview());
    const r = await commitEdit(deps, 'e1');
    expect(r.files).toEqual(['a.ts', 'b.ts', 'c.ts'].map(f));
    for (const n of ['a.ts', 'b.ts', 'c.ts']) expect(readFileSync(join(root, n), 'utf8')).toBe(`export const ${n[0]} = 2;\r\n`);
    expect(requests).toEqual([
      { kind: 'invalidate', fileNames: r.files },
      { kind: 'diagnostics', fileNames: r.files }, // after-diagnostics for diagnosticsDelta, asked only AFTER the invalidate
    ]);
    expect(r.diagnosticsDelta).toEqual({ added: [], removed: [] });
  });

  it('a read-only third file fails the apply as a whole: reported failure, every file restored byte-for-byte, worker invalidated', async () => {
    const originals = Object.fromEntries(['a.ts', 'b.ts', 'c.ts'].map((n) => [n, readFileSync(join(root, n))]));
    chmodSync(join(root, 'c.ts'), 0o444);
    deps.store.stage(preview());
    let err: unknown;
    await commitEdit(deps, 'e1').catch((e: unknown) => (err = e));
    expect(err).toBeInstanceOf(PartialWriteError);
    const pw = err as PartialWriteError;
    expect(pw.failedAt).toBe(f('c.ts'));
    expect(pw.wrote).toEqual([f('a.ts'), f('b.ts')]);
    expect(pw.revertFailed).toEqual([]);
    for (const n of ['a.ts', 'b.ts', 'c.ts']) expect(readFileSync(join(root, n)).equals(originals[n]!)).toBe(true);
    // a.ts/b.ts were rewritten then restored: the worker must not keep pre-restore versions
    expect(requests).toEqual([{ kind: 'invalidate', fileNames: [f('a.ts'), f('b.ts'), f('c.ts')] }]);
  });

  it('a failed apply leaves nothing to revert (no phantom undo record)', async () => {
    chmodSync(join(root, 'c.ts'), 0o444);
    deps.store.stage(preview());
    await commitEdit(deps, 'e1').catch(() => undefined);
    expect(() => deps.store.revertLast(deps.io)).toThrowError(/nothing to revert/i);
  });
});

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { EditStore, PartialWriteError } from '../src/host/edit-store.js';
import { commitEdit, type ApplyDeps } from '../src/host/apply.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { hashContent } from '../src/core/hash.js';
import { normalizePath } from '../src/core/paths.js';
import type { EditPreview } from '../src/core/types.js';

// Injected-failure test (design l.368) against the REAL FileWriter: the write of the third of three
// files genuinely fails, and the whole tree must come back.
//
// FileWriter writes a temp file beside the target and renames it over. What blocks that differs by
// platform: on win32 a read-only TARGET refuses the rename; on POSIX the rename is governed by the
// DIRECTORY, so the directory holding the third file is made read-only instead. The third file
// lives in its own subdirectory so that only its write fails.
const NAMES = ['a.ts', 'b.ts', 'sub/c.ts'] as const;
const THIRD = 'sub/c.ts';
const isRoot = process.platform !== 'win32' && process.getuid?.() === 0;

let root: string;
const requests: Record<string, unknown>[] = [];
let deps: ApplyDeps;
const f = (n: string) => normalizePath(join(root, n));
const source = (n: string, v: number) => `export const ${basename(n)[0]} = ${v};\r\n`;

function makeThirdUnwritable(): void {
  if (process.platform === 'win32') chmodSync(join(root, THIRD), 0o444);
  else chmodSync(join(root, 'sub'), 0o555);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'af-'));
  mkdirSync(join(root, 'sub'));
  for (const n of NAMES) writeFileSync(join(root, n), source(n, 1));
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
  for (const [p, mode] of [[join(root, 'sub'), 0o755], [join(root, THIRD), 0o666]] as const) {
    try {
      chmodSync(p, mode);
    } catch {
      /* already removed */
    }
  }
  rmSync(root, { recursive: true, force: true });
});

function preview(): EditPreview {
  return {
    editId: 'e1',
    workspaceId: 'ws_1',
    fileChanges: NAMES.map((n) => ({ fileName: f(n), textChanges: [{ span: { start: 17, length: 1 }, newText: '2' }] })),
    diff: '',
    affectedFiles: NAMES.map(f),
    preconditions: Object.fromEntries(NAMES.map((n) => [f(n), hashContent(readFileSync(join(root, n), 'utf8'))])),
    diagnosticsBefore: [],
  };
}

describe('apply with a genuinely failing write (real FileWriter)', () => {
  it('all-succeed baseline: three files edited, worker told about all three', async () => {
    deps.store.stage(preview());
    const r = await commitEdit(deps, 'e1');
    expect(r.files).toEqual(NAMES.map(f));
    for (const n of NAMES) expect(readFileSync(join(root, n), 'utf8')).toBe(source(n, 2));
    expect(requests).toEqual([
      { kind: 'invalidate', fileNames: r.files },
      { kind: 'diagnostics', fileNames: r.files }, // after-diagnostics for diagnosticsDelta, asked only AFTER the invalidate
    ]);
    expect(r.diagnosticsDelta).toEqual({ added: [], removed: [] });
  });

  // root bypasses POSIX permission checks, so no chmod can make the write fail.
  it.skipIf(isRoot)('an unwritable third file fails the apply as a whole: reported failure, every file restored byte-for-byte, worker invalidated', async () => {
    const originals = Object.fromEntries(NAMES.map((n) => [n, readFileSync(join(root, n))]));
    makeThirdUnwritable();
    deps.store.stage(preview());
    let err: unknown;
    await commitEdit(deps, 'e1').catch((e: unknown) => (err = e));
    expect(err).toBeInstanceOf(PartialWriteError);
    const pw = err as PartialWriteError;
    expect(pw.failedAt).toBe(f(THIRD));
    expect(pw.wrote).toEqual([f('a.ts'), f('b.ts')]);
    expect(pw.revertFailed).toEqual([]);
    for (const n of NAMES) expect(readFileSync(join(root, n)).equals(originals[n]!)).toBe(true);
    // a.ts/b.ts were rewritten then restored: the worker must not keep pre-restore versions
    expect(requests).toEqual([{ kind: 'invalidate', fileNames: NAMES.map(f) }]);
  });

  it.skipIf(isRoot)('a failed apply leaves nothing to revert (no phantom undo record)', async () => {
    makeThirdUnwritable();
    deps.store.stage(preview());
    await commitEdit(deps, 'e1').catch(() => undefined);
    expect(() => deps.store.revertLast(deps.io)).toThrowError(/nothing to revert/i);
  });
});

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadUndoState, saveUndoState } from '../src/host/undo-store.js';
import { commitEdit, revertLastEdit, type ApplyDeps } from '../src/host/apply.js';
import { EditStore, type EditIo } from '../src/host/edit-store.js';
import type { EditPreview, UndoRecord } from '../src/core/types.js';
import { hashContent } from '../src/core/hash.js';

let tmpParent: string;
let stateDir: string;

beforeEach(() => {
  tmpParent = mkdtempSync(join(tmpdir(), 'undo-store-test-'));
  stateDir = join(tmpParent, 'state');
  process.env.TS_MCP_STATE_DIR = stateDir;
});

afterEach(() => {
  delete process.env.TS_MCP_STATE_DIR;
  try {
    rmSync(tmpParent, { recursive: true, force: true });
  } catch {
    // ignore cleanup errors
  }
});

/** Corrupts every state file currently on disk (there is exactly one per configPath saved so far). */
function corruptStateFiles(content: string): void {
  mkdirSync(stateDir, { recursive: true });
  for (const f of readdirSync(stateDir)) writeFileSync(join(stateDir, f), content, 'utf8');
}

function memIo(files: Record<string, string>): EditIo {
  return {
    read: (f) => {
      const v = files[f];
      if (v === undefined) throw new Error(`missing ${f}`);
      return v;
    },
    write: (f, c) => {
      files[f] = c;
    },
  };
}

function preview(files: Record<string, string>, id = 'e1', at = 0, newText = 'Z'): EditPreview {
  return {
    editId: id,
    workspaceId: 'ws_1',
    fileChanges: Object.keys(files).map((f) => ({
      fileName: f,
      textChanges: [{ span: { start: at, length: 1 }, newText }],
    })),
    diff: '',
    affectedFiles: Object.keys(files),
    preconditions: Object.fromEntries(Object.entries(files).map(([f, c]) => [f, hashContent(c)])),
    diagnosticsBefore: [],
  };
}

describe('undo-store', () => {
  it('round-trips records and the sequence counter', () => {
    const records: UndoRecord[] = [{ sequence: 3, files: [{ fileName: 'a.ts', before: 'a', after: 'b' }] }];
    saveUndoState('/proj/tsconfig.json', records, 3);
    expect(loadUndoState('/proj/tsconfig.json')).toEqual({ records, seq: 3 });
  });

  it('returns undefined for a never-persisted configPath (state dir not yet created)', () => {
    expect(loadUndoState('/proj/never-seen/tsconfig.json')).toBeUndefined();
  });

  it('tolerates a corrupt (non-JSON) state file without throwing', () => {
    saveUndoState('/proj/tsconfig.json', [], 0);
    corruptStateFiles('{ not valid json');
    expect(loadUndoState('/proj/tsconfig.json')).toBeUndefined();
  });

  it('tolerates a well-formed JSON file with the wrong shape', () => {
    saveUndoState('/proj/tsconfig.json', [], 0);
    corruptStateFiles(JSON.stringify({ unrelated: true }));
    expect(loadUndoState('/proj/tsconfig.json')).toBeUndefined();
  });

  it('isolates state per configPath (independent identities, not shared storage)', () => {
    saveUndoState('/proj/a/tsconfig.json', [{ sequence: 1, files: [] }], 1);
    saveUndoState('/proj/b/tsconfig.json', [{ sequence: 7, files: [] }], 7);
    expect(loadUndoState('/proj/a/tsconfig.json')).toEqual({ records: [{ sequence: 1, files: [] }], seq: 1 });
    expect(loadUndoState('/proj/b/tsconfig.json')).toEqual({ records: [{ sequence: 7, files: [] }], seq: 7 });
  });

  it('a later save for one configPath does not affect a different configPath', () => {
    saveUndoState('/proj/a/tsconfig.json', [{ sequence: 1, files: [] }], 1);
    saveUndoState('/proj/b/tsconfig.json', [{ sequence: 9, files: [] }], 9);
    saveUndoState('/proj/a/tsconfig.json', [{ sequence: 2, files: [] }], 2);
    expect(loadUndoState('/proj/a/tsconfig.json')).toEqual({ records: [{ sequence: 2, files: [] }], seq: 2 });
    expect(loadUndoState('/proj/b/tsconfig.json')).toEqual({ records: [{ sequence: 9, files: [] }], seq: 9 });
  });

  it(
    'sequence-reissue regression: commit, revert-last, persist, then a fresh EditStore built ' +
      'from the persisted state never reissues the reverted sequence',
    () => {
      const configPath = '/proj/tsconfig.json';
      const files = { 'a.ts': 'abc' };
      const store = new EditStore('ws_1');
      store.stage(preview(files));
      const first = store.commit('e1', memIo(files)).sequence;

      store.revertLast(memIo(files)); // splices the record out of #undo; #seq is untouched in-memory
      saveUndoState(configPath, store.snapshotUndo(), store.seq); // what apply.ts's persistUndoState does

      const restored = loadUndoState(configPath)!;
      expect(restored.records).toEqual([]); // the reverted record is gone from disk too

      // A fresh process restoring from disk: must pass BOTH records and seq, or the sequence
      // reissue trap reopens (edit-store.ts constructor falls back to max-derivation over records).
      const revived = new EditStore('ws_1', restored.records, restored.seq);
      revived.stage(preview(files, 'e2', 0, 'Y'));
      const second = revived.commit('e2', memIo(files)).sequence;

      expect(second).toBeGreaterThan(first);
      expect(second).not.toBe(first);
    },
  );

  describe('persist failures are flagged, not swallowed', () => {
    /** Makes the configured state dir un-creatable: its parent is a FILE, so `mkdirSync` throws. */
    function wedgeStateDir(): void {
      const blocker = join(tmpParent, 'blocker');
      writeFileSync(blocker, 'not a directory', 'utf8');
      process.env.TS_MCP_STATE_DIR = join(blocker, 'state');
    }

    it('saveUndoState returns [] when the write succeeds', () => {
      expect(saveUndoState('/proj/tsconfig.json', [], 0)).toEqual([]);
    });

    it('saveUndoState returns a warning (and still does not throw) when the state dir is unwritable', () => {
      wedgeStateDir();
      const warnings = saveUndoState('/proj/tsconfig.json', [], 0);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatch(/^could not persist undo state: /);
    });

    function applyDeps(files: Record<string, string>, configPath?: string): ApplyDeps {
      const io = memIo(files);
      return {
        workspaceId: 'ws_1',
        // Satisfies both request shapes apply.ts issues: `invalidate` ignores the reply, and
        // `deltaAgainst` wants `{ diagnostics, unchecked? }` — an empty, warning-free delta.
        supervisor: { request: async () => ({ diagnostics: [], unchecked: [] }) as never },
        store: new EditStore('ws_1'),
        io: { ...io, isReadOnly: () => false },
        configPath,
      };
    }

    it('commitEdit surfaces the persist failure on ApplyResult.warnings', async () => {
      wedgeStateDir();
      const files = { 'a.ts': 'abc' };
      const deps = applyDeps(files, '/proj/tsconfig.json');
      deps.store.stage(preview(files));
      const result = await commitEdit(deps, 'e1');
      expect(result.warnings).toContainEqual(expect.stringMatching(/^could not persist undo state: /));
    });

    it('revert surfaces the persist failure on ApplyResult.warnings', async () => {
      const files = { 'a.ts': 'abc' };
      const deps = applyDeps(files, '/proj/tsconfig.json');
      deps.store.stage(preview(files));
      await commitEdit(deps, 'e1');
      wedgeStateDir(); // only the revert's persist fails
      const result = await revertLastEdit(deps);
      expect(result.warnings).toContainEqual(expect.stringMatching(/^could not persist undo state: /));
    });

    it('commit/revert warnings stay empty when persistence succeeds', async () => {
      const files = { 'a.ts': 'abc' };
      const deps = applyDeps(files, '/proj/tsconfig.json');
      deps.store.stage(preview(files));
      expect((await commitEdit(deps, 'e1')).warnings).toEqual([]);
      expect((await revertLastEdit(deps)).warnings).toEqual([]);
    });

    it('commit/revert warnings stay empty when configPath is unset (persistence is a no-op)', async () => {
      wedgeStateDir(); // irrelevant: without configPath nothing is persisted
      const files = { 'a.ts': 'abc' };
      const deps = applyDeps(files);
      deps.store.stage(preview(files));
      expect((await commitEdit(deps, 'e1')).warnings).toEqual([]);
      expect((await revertLastEdit(deps)).warnings).toEqual([]);
    });
  });
});

import { describe, expect, it } from 'vitest';
import { errorCodeOf } from '../src/core/error-codes.js';
import {
  EditStore,
  MAX_EDITID_TOMBSTONES,
  MAX_STAGED_PREVIEWS,
  MAX_UNDO_BYTES,
  MAX_UNDO_RECORDS,
  PartialWriteError,
  PreconditionDriftError,
  RevertConflictError,
  RevertFailedError,
  UnknownEditIdError,
  type EditIo,
} from '../src/host/edit-store.js';
import { hashContent } from '../src/core/hash.js';
import type { EditPreview, UndoRecord } from '../src/core/types.js';
import { FileWriter } from '../src/host/file-writer.js';
import { PathEscapeError } from '../src/core/paths.js';

// Type-level binding only: FileWriter must stay assignable to EditIo (no runtime writes).
export const _io: EditIo = new FileWriter('/nonexistent-root');

/**
 * failWrite: a file name (fails its forward write, i.e. content starting with Z) or a predicate (file, content).
 * A failing write truncates the file first, like a real half-completed write.
 */
type FailWrite = string | ((f: string, c: string) => boolean);
function memIo(files: Record<string, string>, failWrite?: FailWrite, truncate = true): EditIo {
  const fails = (f: string, c: string): boolean =>
    typeof failWrite === 'string' ? f === failWrite && c.startsWith('Z') : failWrite ? failWrite(f, c) : false;
  return {
    read: (f) => {
      const v = files[f];
      if (v === undefined) throw new Error(`missing ${f}`);
      return v;
    },
    write: (f, c) => {
      if (fails(f, c)) {
        if (truncate) files[f] = ''; // simulated truncation
        throw new Error('EPERM: simulated');
      }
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

function caught(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error('should have thrown');
}

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error('expected a throw');
}

describe('EditStore commit + drift', () => {
  it('commits when every precondition still matches', () => {
    const files = { 'a.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    const r = store.commit('e1', memIo(files));
    expect(r.files).toEqual(['a.ts']);
    expect(files['a.ts']).toBe('Zbc');
  });

  it('records strictly increasing sequence numbers', () => {
    const files = { 'a.ts': 'abc', 'b.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview({ 'a.ts': 'abc' }, 'e1'));
    const s1 = store.commit('e1', memIo(files)).sequence;
    store.stage(preview({ 'b.ts': 'abc' }, 'e2'));
    const s2 = store.commit('e2', memIo(files)).sequence;
    expect(s1).toBeGreaterThan(0);
    expect(s2).toBeGreaterThan(s1);
  });

  it('refuses and names drifted files when content changed after preview', () => {
    const files = { 'a.ts': 'abc', 'b.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    files['b.ts'] = 'CHANGED BY A PEER';
    const e = caught(() => store.commit('e1', memIo(files)));
    expect(e).toBeInstanceOf(PreconditionDriftError);
    expect((e as PreconditionDriftError).drifted).toEqual(['b.ts']);
    expect((e as PreconditionDriftError).unreadable).toEqual([]);
    expect(files).toEqual({ 'a.ts': 'abc', 'b.ts': 'CHANGED BY A PEER' }); // nothing written
  });

  it('discards the editId after drift so it cannot be retried blindly', () => {
    const files = { 'a.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    files['a.ts'] = 'other';
    expect(() => store.commit('e1', memIo(files))).toThrowError(PreconditionDriftError);
    expect(() => store.commit('e1', memIo(files))).toThrowError(/unknown editId/);
  });

  it('treats an unreadable precondition file as drifted and discards the editId', () => {
    const files: Record<string, string> = { 'a.ts': 'abc', 'b.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    delete files['b.ts']; // peer deleted it
    const e = caught(() => store.commit('e1', memIo(files)));
    expect(e).toBeInstanceOf(PreconditionDriftError);
    expect((e as PreconditionDriftError).drifted).toEqual(['b.ts']);
    expect((e as PreconditionDriftError).unreadable).toEqual(['b.ts']);
    expect(files['a.ts']).toBe('abc');
    expect(() => store.commit('e1', memIo(files))).toThrowError(/unknown editId/);
  });

  it('propagates PathEscapeError from a precondition read instead of folding it into drift', () => {
    const files = { 'a.ts': 'abc', 'b.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    const writes: string[] = [];
    const io: EditIo = {
      read: (f) => {
        if (f === 'b.ts') throw new PathEscapeError(f, '/root');
        return files[f as 'a.ts']!;
      },
      write: (f) => void writes.push(f),
    };
    const e = caught(() => store.commit('e1', io));
    expect(e).toBeInstanceOf(PathEscapeError);
    expect(e).not.toBeInstanceOf(PreconditionDriftError);
    expect(writes).toEqual([]);
    expect(() => store.commit('e1', memIo(files))).toThrowError(/unknown editId/);
  });

  it('rejects an unknown editId', () => {
    expect(() => new EditStore('ws_1').commit('nope', memIo({}))).toThrowError(/unknown editId/);
  });
});

describe('EditStore workspace binding', () => {
  it('refuses to stage a preview minted for another workspace; nothing is committable', () => {
    const files = { 'a.ts': 'abc' };
    const store = new EditStore('ws_1');
    const p = { ...preview(files), workspaceId: 'ws_2' };
    expect(() => store.stage(p)).toThrowError(/ws_2.*ws_1|ws_1.*ws_2/);
    expect(() => store.commit('e1', memIo(files))).toThrowError(/unknown editId/);
    expect(files['a.ts']).toBe('abc');
  });

  it('two stores with different workspaceIds keep independent undo stacks', () => {
    const filesA = { 'a.ts': 'abc' };
    const filesB = { 'b.ts': 'abc' };
    const storeA = new EditStore('ws_1');
    const storeB = new EditStore('ws_2');
    storeA.stage(preview(filesA, 'e1'));
    storeB.stage({ ...preview(filesB, 'e2'), workspaceId: 'ws_2' });
    storeA.commit('e1', memIo(filesA));
    const seqB = storeB.commit('e2', memIo(filesB)).sequence;
    // B's undo must not see A's apply, and reverting B must not touch A's files
    expect(storeB.revertLast(memIo(filesB))).toBe(seqB);
    expect(filesB['b.ts']).toBe('abc');
    expect(() => storeB.revertLast(memIo(filesB))).toThrowError(/nothing to revert/i);
    expect(filesA['a.ts']).toBe('Zbc');
    storeA.revertLast(memIo(filesA));
    expect(filesA['a.ts']).toBe('abc');
  });
});

describe('EditStore stage path bound', () => {
  it('rejects a fileChange outside affectedFiles', () => {
    const files = { 'a.ts': 'abc', 'evil.ts': 'abc' };
    const p = { ...preview(files), affectedFiles: ['a.ts'] };
    const store = new EditStore('ws_1');
    expect(() => store.stage(p)).toThrowError(/evil\.ts.*affectedFiles/);
    expect(() => store.commit('e1', memIo(files))).toThrowError(/unknown editId/);
    expect(files['evil.ts']).toBe('abc');
  });

  it('rejects a fileChange with no precondition (unguarded write)', () => {
    const files = { 'a.ts': 'abc', 'b.ts': 'abc' };
    const p = preview(files);
    delete p.preconditions['b.ts'];
    const store = new EditStore('ws_1');
    expect(() => store.stage(p)).toThrowError(/b\.ts.*precondition/);
    expect(() => store.commit('e1', memIo(files))).toThrowError(/unknown editId/);
  });

  it('rejects duplicate fileNames in fileChanges', () => {
    const files = { 'a.ts': 'abc' };
    const p = preview(files);
    p.fileChanges.push({ fileName: 'a.ts', textChanges: [{ span: { start: 1, length: 1 }, newText: 'Q' }] });
    expect(() => new EditStore('ws_1').stage(p)).toThrowError(/duplicate.*a\.ts/i);
  });

  it('still allows preconditions/affectedFiles naming files with no change', () => {
    const files = { 'a.ts': 'abc', 'guard.ts': 'xyz' };
    const p = preview(files);
    p.fileChanges = p.fileChanges.filter((c) => c.fileName === 'a.ts');
    const store = new EditStore('ws_1');
    store.stage(p);
    store.commit('e1', memIo(files));
    expect(files['a.ts']).toBe('Zbc');
    expect(files['guard.ts']).toBe('xyz');
  });

  it('a guard-only file that drifted still refuses the whole apply', () => {
    const files = { 'a.ts': 'abc', 'guard.ts': 'xyz' };
    const p = preview(files);
    p.fileChanges = p.fileChanges.filter((c) => c.fileName === 'a.ts');
    const store = new EditStore('ws_1');
    store.stage(p);
    files['guard.ts'] = 'changed';
    expect(() => store.commit('e1', memIo(files))).toThrowError(PreconditionDriftError);
    expect(files['a.ts']).toBe('abc');
  });
});

describe('EditStore partial-write revert', () => {
  it('reverts a partial write fully and reports failure, not partial success', () => {
    const files = { 'a.ts': 'abc', 'b.ts': 'abc', 'c.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    const e = caught(() => store.commit('e1', memIo(files, 'c.ts')));
    expect(e).toBeInstanceOf(PartialWriteError);
    expect((e as PartialWriteError).failedAt).toBe('c.ts');
    expect((e as PartialWriteError).wrote).toEqual(['a.ts', 'b.ts']);
    expect((e as PartialWriteError).revertFailed).toEqual([]);
    expect((e as PartialWriteError).revertCauses).toEqual({});
    expect((e as PartialWriteError).message).toMatch(/restored 3 of 3/);
    expect(files).toEqual({ 'a.ts': 'abc', 'b.ts': 'abc', 'c.ts': 'abc' });
    // no undo record is left behind for a failed apply
    expect(() => store.revertLast(memIo(files))).toThrowError(/nothing to revert/i);
  });

  it('failedAt is the file whose write threw', () => {
    const files = { 'a.ts': 'abc', 'b.ts': 'abc', 'c.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    const e = caught(() => store.commit('e1', memIo(files, 'b.ts'))) as PartialWriteError;
    expect(e.failedAt).toBe('b.ts');
    expect(e.wrote).toEqual(['a.ts']);
    expect(files).toEqual({ 'a.ts': 'abc', 'b.ts': 'abc', 'c.ts': 'abc' });
  });

  it('restores the file whose own write threw (it may have been truncated)', () => {
    const files = { 'a.ts': 'abc', 'b.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    // fail only the forward write of b.ts (starts with Z); the revert write ('abc') succeeds
    const io = memIo(files, (f, c) => f === 'b.ts' && c.startsWith('Z'));
    caught(() => store.commit('e1', io));
    expect(files['b.ts']).toBe('abc'); // not '' (truncated)
  });

  it('a failed restore of a file whose forward write never touched it is NOT reported as unrestored (content verified equal to before)', () => {
    const files = { 'a.ts': 'abc', 'b.ts': 'abc', 'c.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    // c.ts is read-only: its forward write throws WITHOUT modifying it, and its restore write throws too.
    const io = memIo(files, (f) => f === 'c.ts', /* truncate */ false);
    const e = caught(() => store.commit('e1', io)) as PartialWriteError;
    expect(e).toBeInstanceOf(PartialWriteError);
    expect(files).toEqual({ 'a.ts': 'abc', 'b.ts': 'abc', 'c.ts': 'abc' });
    expect(e.revertFailed).toEqual([]);
    expect(e.revertCauses).toEqual({});
    expect(e.message).not.toMatch(/could not be restored/i);
  });

  it('a failed restore that DID leave the file modified is still reported (verification is by content, not by hope)', () => {
    const files = { 'a.ts': 'abc', 'b.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    // b.ts forward write truncates then throws; its restore also throws => file left at ''.
    const io = memIo(files, (f) => f === 'b.ts');
    const e = caught(() => store.commit('e1', io)) as PartialWriteError;
    expect(files['b.ts']).toBe('');
    expect(e.revertFailed).toEqual(['b.ts']);
    expect(e.message).toMatch(/could not be restored/i);
  });

  it('keeps reverting when one revert write fails, and reports it plainly', () => {
    const files = { 'a.ts': 'abc', 'b.ts': 'abc', 'c.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    // c.ts forward write fails; the a.ts revert write (content 'abc') also fails
    const io = memIo(files, (f, c) => (f === 'c.ts' && c.startsWith('Z')) || (f === 'a.ts' && c === 'abc'));
    const e = caught(() => store.commit('e1', io)) as PartialWriteError;
    expect(e).toBeInstanceOf(PartialWriteError);
    expect(e.revertFailed).toEqual(['a.ts']);
    expect(Object.keys(e.revertCauses)).toEqual(['a.ts']);
    expect((e.revertCauses['a.ts'] as Error).message).toMatch(/EPERM/);
    expect(e.message).toMatch(/could not be restored/i);
    expect(e.message).toMatch(/a\.ts/);
    expect(files['b.ts']).toBe('abc'); // a later revert was still attempted
    expect(files['c.ts']).toBe('abc'); // failedAt restored
  });

  it('discards the editId after a partial write', () => {
    const files = { 'a.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    caught(() => store.commit('e1', memIo(files, 'a.ts')));
    expect(() => store.commit('e1', memIo(files))).toThrowError(/unknown editId/);
  });

  it('writes nothing when a span is invalid (all contents computed before any write)', () => {
    const files = { 'a.ts': 'abc', 'b.ts': 'abc' };
    const p = preview(files);
    p.fileChanges[1]!.textChanges = [{ span: { start: 99, length: 1 }, newText: 'Z' }];
    const store = new EditStore('ws_1');
    store.stage(p);
    expect(() => store.commit('e1', memIo(files))).toThrowError(/out of range/);
    expect(files).toEqual({ 'a.ts': 'abc', 'b.ts': 'abc' });
    expect(() => store.commit('e1', memIo(files))).toThrowError(/unknown editId/);
    expect(() => store.revertLast(memIo(files))).toThrowError(/nothing to revert/i);
  });

  it('stage clones the preview: mutating the caller object afterwards changes nothing', () => {
    const files = { 'a.ts': 'abc' };
    const p = preview(files);
    const store = new EditStore('ws_1');
    store.stage(p);
    p.fileChanges[0]!.textChanges[0]!.newText = 'EVIL';
    p.fileChanges.push({ fileName: 'other.ts', textChanges: [] });
    p.preconditions['a.ts'] = 'forged';
    store.commit('e1', memIo(files));
    expect(files).toEqual({ 'a.ts': 'Zbc' });
  });
});

describe('EditStore undo record persistence shape', () => {
  it('a JSON round-tripped record carries post-edit text and still reverts', () => {
    const files = { 'a.ts': 'abc', 'b.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    const { sequence } = store.commit('e1', memIo(files));
    const persisted = JSON.parse(JSON.stringify(store.snapshotUndo())) as UndoRecord[];
    expect(persisted[0]!.files.map((f) => f.after)).toEqual(['Zbc', 'Zbc']); // text, not a hash

    const revived = new EditStore('ws_1', persisted);
    expect(revived.revertLast(memIo(files))).toBe(sequence);
    expect(files).toEqual({ 'a.ts': 'abc', 'b.ts': 'abc' });
  });

  it('a JSON round-tripped record still rolls forward after a failing revert write', () => {
    const files = { 'a.ts': 'abc', 'b.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    store.commit('e1', memIo(files));
    const revived = new EditStore('ws_1', JSON.parse(JSON.stringify(store.snapshotUndo())) as UndoRecord[]);
    const bad = memIo(files, (f, c) => f === 'b.ts' && c === 'abc');
    const e = caught(() => revived.revertLast(bad)) as RevertFailedError;
    expect(e).toBeInstanceOf(RevertFailedError);
    expect(e.rolledForward).toEqual(['a.ts', 'b.ts']);
    expect(files).toEqual({ 'a.ts': 'Zbc', 'b.ts': 'Zbc' }); // rolled forward from persisted text
    revived.revertLast(memIo(files));
    expect(files).toEqual({ 'a.ts': 'abc', 'b.ts': 'abc' });
  });

  it('sequences continue past restored records', () => {
    const files = { 'a.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    const first = store.commit('e1', memIo(files)).sequence;
    const revived = new EditStore('ws_1', store.snapshotUndo());
    revived.stage(preview(files, 'e2', 1, 'Y'));
    expect(revived.commit('e2', memIo(files)).sequence).toBeGreaterThan(first);
  });

  it('exposes the current counter via the seq getter', () => {
    const store = new EditStore('ws_1');
    expect(store.seq).toBe(0);
    const files = { 'a.ts': 'abc' };
    store.stage(preview(files));
    const { sequence } = store.commit('e1', memIo(files));
    expect(store.seq).toBe(sequence);
  });

  it('initialSeq prevents reissue when the highest-sequence record was reverted before persisting', () => {
    // Without initialSeq, #seq is re-derived from initialUndo's max. A revert splices the record
    // out of #undo without touching #seq (edit-store.ts #revert), so persisting AFTER a revert of
    // the newest apply loses the high-water mark: a naive revive would recompute a LOWER #seq from
    // whatever remains and could reissue a sequence number already handed out.
    const files = { 'a.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    const first = store.commit('e1', memIo(files)).sequence;
    store.revertLast(memIo(files)); // #undo is now empty; #seq (in-memory) still remembers `first`
    expect(store.snapshotUndo()).toEqual([]);

    const revived = new EditStore('ws_1', store.snapshotUndo(), store.seq);
    revived.stage(preview(files, 'e2', 0, 'Y'));
    const second = revived.commit('e2', memIo(files)).sequence;
    expect(second).toBeGreaterThan(first);

    // The bug this guards: re-deriving from the (now empty) record set alone recomputes 0,
    // so the very next commit would reissue `first` again.
    const buggyRevive = new EditStore('ws_1', store.snapshotUndo());
    expect(buggyRevive.seq).toBe(0);
  });
});

describe('EditStore undo', () => {
  it('revertLast restores pre-edit content and returns the sequence', () => {
    const files = { 'a.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    const { sequence } = store.commit('e1', memIo(files));
    expect(files['a.ts']).toBe('Zbc');
    expect(store.revertLast(memIo(files))).toBe(sequence);
    expect(files['a.ts']).toBe('abc');
  });

  it('propagates PathEscapeError from a revert read instead of folding it into a RevertConflictError', () => {
    const files = { 'a.ts': 'abc', 'b.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    const { sequence } = store.commit('e1', memIo(files));
    const writes: string[] = [];
    const io: EditIo = {
      read: (f) => {
        if (f === 'b.ts') throw new PathEscapeError(f, '/root');
        return files[f as 'a.ts']!;
      },
      write: (f) => void writes.push(f),
    };
    const e = caught(() => store.revertLast(io));
    expect(e).toBeInstanceOf(PathEscapeError);
    expect(e).not.toBeInstanceOf(RevertConflictError);
    expect(writes).toEqual([]);
    // The refusal dropped nothing: the record still reverts through a well-behaved io.
    expect(store.revertLast(memIo(files))).toBe(sequence);
    expect(files).toEqual({ 'a.ts': 'abc', 'b.ts': 'abc' });
  });

  it('the same record cannot be reverted twice', () => {
    const files = { 'a.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    store.commit('e1', memIo(files));
    store.revertLast(memIo(files));
    expect(() => store.revertLast(memIo(files))).toThrowError(/nothing to revert/i);
  });

  it('revertBySequence targets a specific apply (different files)', () => {
    const files = { 'a.ts': 'abc', 'b.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview({ 'a.ts': 'abc' }, 'e1'));
    const first = store.commit('e1', memIo(files));
    store.stage(preview({ 'b.ts': 'abc' }, 'e2'));
    store.commit('e2', memIo(files));
    store.revertBySequence(first.sequence, memIo(files));
    expect(files).toEqual({ 'a.ts': 'abc', 'b.ts': 'Zbc' });
  });

  it('revertBySequence with an unknown sequence errors and touches nothing', () => {
    const files = { 'a.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    store.commit('e1', memIo(files));
    const err = thrown(() => store.revertBySequence(999, memIo(files)));
    expect(err).toMatchObject({ name: 'UnknownApplySequenceError', message: 'No applied edit with sequence 999' });
    expect(errorCodeOf(err)).toBe('UnknownApplySequence');
    expect(files['a.ts']).toBe('Zbc');
  });

  it('revertLast with nothing applied is an error, not a silent no-op', () => {
    expect(() => new EditStore('ws_1').revertLast(memIo({}))).toThrowError(/nothing to revert/i);
    const err = thrown(() => new EditStore('ws_1').revertLast(memIo({})));
    expect(err).toMatchObject({ name: 'NothingToRevertError', message: 'Nothing to revert.' });
    expect(errorCodeOf(err)).toBe('NothingToRevert');
  });

  it('out-of-order same-file reversal is refused, touches nothing, and stays revertible in order', () => {
    const files = { 'a.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files, 'e1', 0, 'Z'));
    const first = store.commit('e1', memIo(files)); // abc -> Zbc
    store.stage(preview(files, 'e2', 1, 'Y'));
    store.commit('e2', memIo(files)); // Zbc -> ZYc
    expect(files['a.ts']).toBe('ZYc');

    const e = caught(() => store.revertBySequence(first.sequence, memIo(files)));
    expect(e).toBeInstanceOf(RevertConflictError);
    expect((e as RevertConflictError).conflicted).toEqual(['a.ts']);
    expect(files['a.ts']).toBe('ZYc'); // untouched

    // record survived the refusal: right order works
    store.revertLast(memIo(files));
    expect(files['a.ts']).toBe('Zbc');
    store.revertBySequence(first.sequence, memIo(files));
    expect(files['a.ts']).toBe('abc');
  });

  it('a peer edit between commit and revertLast is refused, file untouched, record kept', () => {
    const files = { 'a.ts': 'abc', 'b.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    store.commit('e1', memIo(files));
    files['b.ts'] = 'PEER WORK';
    const e = caught(() => store.revertLast(memIo(files)));
    expect(e).toBeInstanceOf(RevertConflictError);
    expect((e as RevertConflictError).conflicted).toEqual(['b.ts']);
    expect(files).toEqual({ 'a.ts': 'Zbc', 'b.ts': 'PEER WORK' }); // nothing touched, even a.ts
    // peer work undone by the peer -> the record is still revertible
    files['b.ts'] = 'Zbc';
    store.revertLast(memIo(files));
    expect(files).toEqual({ 'a.ts': 'abc', 'b.ts': 'abc' });
  });

  it('a deleted file counts as conflicted', () => {
    const files: Record<string, string> = { 'a.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    store.commit('e1', memIo(files));
    delete files['a.ts'];
    const e = caught(() => store.revertLast(memIo(files)));
    expect(e).toBeInstanceOf(RevertConflictError);
    expect((e as RevertConflictError).conflicted).toEqual(['a.ts']);
  });

  it('a failing revert write rolls reverted files forward, keeps the record, and reports structurally', () => {
    const files = { 'a.ts': 'abc', 'b.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    store.commit('e1', memIo(files));
    const bad = memIo(files, (f, c) => f === 'b.ts' && c === 'abc');
    const e = caught(() => store.revertLast(bad)) as RevertFailedError;
    expect(e).toBeInstanceOf(RevertFailedError);
    expect(e.failedAt).toBe('b.ts');
    expect(e.rolledForward).toEqual(['a.ts', 'b.ts']);
    expect(e.stuck).toEqual([]);
    expect(Object.keys(e.causes)).toEqual(['b.ts']);
    expect((e.causes['b.ts'] as Error).message).toMatch(/EPERM/);
    expect(files).toEqual({ 'a.ts': 'Zbc', 'b.ts': 'Zbc' });
    store.revertLast(memIo(files));
    expect(files).toEqual({ 'a.ts': 'abc', 'b.ts': 'abc' });
  });

  it('double failure stays recoverable: file already at before is satisfied on retry', () => {
    const files = { 'a.ts': 'abc', 'b.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    store.commit('e1', memIo(files));
    let locked = true;
    // revert of b.ts fails, and the roll-forward of a.ts (content 'Zbc') fails too
    const io = memIo(files, (f, c) => locked && ((f === 'b.ts' && c === 'abc') || (f === 'a.ts' && c === 'Zbc')), false);
    const e = caught(() => store.revertLast(io)) as RevertFailedError;
    expect(e).toBeInstanceOf(RevertFailedError);
    expect(e.failedAt).toBe('b.ts');
    expect(e.stuck).toEqual(['a.ts']);
    expect(e.rolledForward).toEqual(['b.ts']);
    expect(Object.keys(e.causes).sort()).toEqual(['a.ts', 'b.ts']);
    expect(files['a.ts']).toBe('abc'); // stuck at before
    locked = false;
    expect(() => store.revertLast(io)).not.toThrow();
    expect(files).toEqual({ 'a.ts': 'abc', 'b.ts': 'abc' });
  });

  it('a file at neither after nor before content is still a conflict', () => {
    const files = { 'a.ts': 'abc', 'b.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    store.commit('e1', memIo(files));
    files['a.ts'] = 'THIRD CONTENT';
    const e = caught(() => store.revertLast(memIo(files)));
    expect(e).toBeInstanceOf(RevertConflictError);
    expect((e as RevertConflictError).conflicted).toEqual(['a.ts']);
    expect(files).toEqual({ 'a.ts': 'THIRD CONTENT', 'b.ts': 'Zbc' });
  });

  it('pre-edit content a LATER apply produced is superseded, not satisfied: refused, nothing touched', () => {
    const files = { 'a.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files, 'e1', 0, 'Z'));
    const first = store.commit('e1', memIo(files)); // abc -> Zbc
    store.stage(preview(files, 'e2', 0, 'a'));
    const second = store.commit('e2', memIo(files)); // Zbc -> abc, i.e. back to rec1.before by content
    expect(files['a.ts']).toBe('abc');

    const e = caught(() => store.revertBySequence(first.sequence, memIo(files)));
    expect(e).toBeInstanceOf(RevertConflictError);
    expect((e as RevertConflictError).conflicted).toEqual(['a.ts']);
    expect((e as RevertConflictError).superseded).toEqual(['a.ts']);
    expect(files['a.ts']).toBe('abc'); // untouched
    // BOTH records survive the refusal: the old bug spliced rec1 out and reported success.
    expect(store.peekBySequence(first.sequence)).toBeDefined();
    expect(store.peekBySequence(second.sequence)).toBeDefined();

    // newest-first is the safe recovery, and it still restores exactly.
    store.revertLast(memIo(files)); // abc -> Zbc
    expect(files['a.ts']).toBe('Zbc');
    store.revertBySequence(first.sequence, memIo(files)); // Zbc -> abc
    expect(files['a.ts']).toBe('abc');
    expect(store.peekLast()).toBeUndefined();
  });

  it('pre-edit content with NO later record is still the satisfied retry path', () => {
    const files = { 'a.ts': 'abc', 'b.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    store.commit('e1', memIo(files)); // both -> Zbc
    files['a.ts'] = 'abc'; // as an earlier doubly-failed revert would have left it
    expect(() => store.revertLast(memIo(files))).not.toThrow();
    expect(files).toEqual({ 'a.ts': 'abc', 'b.ts': 'abc' });
    expect(store.peekLast()).toBeUndefined();
  });

  it('RevertFailedError.causes carries the revert cause for failedAt and roll-forward causes for the rest', () => {
    const files: Record<string, string> = { 'a.ts': 'abc', 'b.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    store.commit('e1', memIo(files)); // both -> Zbc
    // a.ts reverts, then its roll-forward fails; b.ts's revert write fails. Distinguishable messages,
    // which memIo's single 'EPERM: simulated' constant cannot provide.
    const io: EditIo = {
      read: (f) => {
        const v = files[f];
        if (v === undefined) throw new Error(`missing ${f}`);
        return v;
      },
      write: (f, c) => {
        if (f === 'b.ts' && c === 'abc') throw new Error('REVERT-FAIL');
        if (f === 'a.ts' && c === 'Zbc') throw new Error('ROLLFORWARD-FAIL');
        files[f] = c;
      },
    };
    const e = caught(() => store.revertLast(io)) as RevertFailedError;
    expect(e).toBeInstanceOf(RevertFailedError);
    expect(e.failedAt).toBe('b.ts');
    expect((e.causes['b.ts'] as Error).message).toBe('REVERT-FAIL');
    expect((e.causes['a.ts'] as Error).message).toBe('ROLLFORWARD-FAIL');
    expect(e.rolledForward).toEqual(['b.ts']);
    expect(e.stuck).toEqual(['a.ts']);
  });
});

describe('EditStore staged-preview bound (I6)', () => {
  it('the 26th staged preview evicts the oldest; its editId is then unknown, the others still commit', () => {
    const files = { 'a.ts': 'abc' };
    const store = new EditStore('ws_1');
    expect(MAX_STAGED_PREVIEWS).toBe(25);
    for (let i = 0; i < MAX_STAGED_PREVIEWS + 1; i++) store.stage(preview(files, `e${i}`));
    expect(() => store.commit('e0', memIo(files))).toThrowError(/unknown editId: e0/);
    // the second-oldest survived and still applies
    expect(store.commit('e1', memIo(files)).files).toEqual(['a.ts']);
    expect(files['a.ts']).toBe('Zbc');
  });

  it('exactly 25 previews evict nothing', () => {
    const files = { 'a.ts': 'abc' };
    const store = new EditStore('ws_1');
    for (let i = 0; i < MAX_STAGED_PREVIEWS; i++) store.stage(preview(files, `e${i}`));
    expect(store.commit('e0', memIo(files)).files).toEqual(['a.ts']);
  });

  it('re-staging an existing editId refreshes it without evicting another', () => {
    const files = { 'a.ts': 'abc' };
    const store = new EditStore('ws_1');
    for (let i = 0; i < MAX_STAGED_PREVIEWS; i++) store.stage(preview(files, `e${i}`));
    store.stage(preview(files, 'e0')); // same id again: still 25 distinct previews
    expect(store.commit('e1', memIo(files)).files).toEqual(['a.ts']);
  });
});

describe('EditStore unknown editId reason (bl: evicted-editid-message)', () => {
  function unknownErr(fn: () => unknown): UnknownEditIdError {
    const e = caught(fn);
    expect(e).toBeInstanceOf(UnknownEditIdError);
    return e as UnknownEditIdError;
  }

  it('an id pushed out by the staged-preview cap reads evicted', () => {
    const files = { 'a.ts': 'abc' };
    const store = new EditStore('ws_1');
    for (let i = 0; i < MAX_STAGED_PREVIEWS + 1; i++) store.stage(preview(files, `e${i}`));
    const e = unknownErr(() => store.commit('e0', memIo(files)));
    expect(e.reason).toBe('evicted');
    expect(e.editId).toBe('e0');
    expect(e.name).toBe('UnknownEditIdError');
    expect(e.message).toMatch(/^unknown editId: e0 \(evicted/);
    expect(e.message).toMatch(/rename_preview/);
  });

  it('an id already applied reads consumed', () => {
    const files = { 'a.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    store.commit('e1', memIo(files));
    const e = unknownErr(() => store.commit('e1', memIo(files)));
    expect(e.reason).toBe('consumed');
    expect(e.message).toMatch(/unknown editId: e1 \(consumed/);
  });

  it('an id refused on drift reads consumed on retry', () => {
    const files = { 'a.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    files['a.ts'] = 'xyz';
    expect(() => store.commit('e1', memIo(files))).toThrowError(PreconditionDriftError);
    expect(unknownErr(() => store.commit('e1', memIo(files))).reason).toBe('consumed');
  });

  it('an id never staged reads unknown', () => {
    const e = unknownErr(() => new EditStore('ws_1').commit('nope', memIo({})));
    expect(e.reason).toBe('unknown');
    expect(e.message).toMatch(/^unknown editId: nope \(never issued/);
  });

  it('re-staging a consumed id makes it live again', () => {
    const files = { 'a.ts': 'abc' };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    store.commit('e1', memIo(files));
    store.stage(preview(files, 'e1', 1));
    expect(store.commit('e1', memIo(files)).files).toEqual(['a.ts']);
    expect(files['a.ts']).toBe('ZZc');
  });

  it('tombstones are bounded: the oldest reason is forgotten and reads unknown', () => {
    const files = { 'a.ts': 'abc' };
    const store = new EditStore('ws_1');
    const total = MAX_STAGED_PREVIEWS + MAX_EDITID_TOMBSTONES + 1;
    for (let i = 0; i < total; i++) store.stage(preview(files, `e${i}`));
    // e0 was the first of MAX_EDITID_TOMBSTONES + 1 evictions, so its tombstone aged out
    expect(unknownErr(() => store.commit('e0', memIo(files))).reason).toBe('unknown');
    expect(unknownErr(() => store.commit('e1', memIo(files))).reason).toBe('evicted');
  });
});

describe('EditStore undo-history bound (bl: undo-history-bounds)', () => {
  it('a commit past MAX_UNDO_RECORDS evicts the oldest record and reports the count', () => {
    const files = { 'a.ts': 'a'.repeat(MAX_UNDO_RECORDS + 2) };
    const store = new EditStore('ws_1');
    const sequences: number[] = [];
    for (let i = 0; i <= MAX_UNDO_RECORDS; i++) {
      store.stage(preview(files, `e${i}`, i, 'Z'));
      const r = store.commit(`e${i}`, memIo(files));
      sequences.push(r.sequence);
      expect(r.evicted).toBe(i === MAX_UNDO_RECORDS ? 1 : 0);
    }

    // the oldest sequence was evicted: reverting it fails with the SAME error as an unknown sequence
    expect(() => store.revertBySequence(sequences[0]!, memIo(files))).toThrowError(
      new RegExp(`No applied edit with sequence ${sequences[0]}\\b`),
    );
    // a surviving mid-stack record is still tracked (not evicted, unlike sequences[0])
    expect(store.peekBySequence(sequences[10]!)?.sequence).toBe(sequences[10]);
    // the newest is still revertible after the eviction cycle
    expect(store.peekLast()?.sequence).toBe(sequences[sequences.length - 1]);
    expect(store.revertLast(memIo(files))).toBe(sequences[sequences.length - 1]);
  });

  it('a single record whose text exceeds MAX_UNDO_BYTES is evicted immediately, reported by the same commit', () => {
    // before+after for one file is ~2x its length; size this so the sum alone exceeds the byte cap.
    const big = 'x'.repeat(Math.ceil(MAX_UNDO_BYTES / 2) + 1024);
    const files = { 'a.ts': big };
    const store = new EditStore('ws_1');
    store.stage(preview(files));
    const r = store.commit('e1', memIo(files));
    expect(r.evicted).toBe(1);
    expect(store.peekLast()).toBeUndefined();
    expect(() => store.revertLast(memIo(files))).toThrowError(/nothing to revert/i);
  });

  it('peekLast/peekBySequence return the record directly without consuming or mutating the undo stack', () => {
    const files = { 'a.ts': 'abc', 'b.ts': 'xyz' };
    const store = new EditStore('ws_1');
    store.stage(preview({ 'a.ts': 'abc' }, 'e1'));
    const first = store.commit('e1', memIo(files));
    store.stage(preview({ 'b.ts': 'xyz' }, 'e2'));
    const second = store.commit('e2', memIo(files));

    expect(store.peekLast()?.sequence).toBe(second.sequence);
    expect(store.peekBySequence(first.sequence)?.sequence).toBe(first.sequence);
    expect(store.peekBySequence(first.sequence)?.files.map((f) => f.fileName)).toEqual(['a.ts']);
    expect(store.peekBySequence(999)).toBeUndefined();

    // repeated peeking is read-only: both records are still independently revertible afterwards
    expect(store.snapshotUndo()).toHaveLength(2);
    store.revertBySequence(first.sequence, memIo(files));
    expect(store.revertLast(memIo(files))).toBe(second.sequence);
  });
});

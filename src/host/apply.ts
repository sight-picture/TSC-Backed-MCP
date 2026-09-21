import { ReadOnlyViolationError } from '../core/read-only.js';
import type { EditPreview, UndoRecord } from '../core/types.js';
import { PartialWriteError, RevertFailedError, type EditIo, type EditStore } from './edit-store.js';
import type { Supervisor } from './supervisor.js';

// The one place that turns "commit / revert an edit" into the full lifecycle:
// read-only refusal, the store transition, and the worker invalidation (amendment A2)
// that keeps mtime+size script versioning honest. Deliberately does NOT import
// FileWriter: disk access arrives as an `EditIo`, so the chokepoint stays with the caller
// (the *_apply / revert_* tool modules).
export type ApplyDeps = {
  workspaceId: string;
  supervisor: Pick<Supervisor, 'request'>;
  store: EditStore;
  io: EditIo & { isReadOnly(): boolean };
};

export type ApplyResult = { sequence: number; files: string[]; warnings: string[] };

async function invalidate(deps: ApplyDeps, files: string[]): Promise<string[]> {
  if (files.length === 0) return [];
  try {
    await deps.supervisor.request(deps.workspaceId, { kind: 'invalidate', fileNames: files });
    return [];
  } catch (e) {
    // The disk change already happened; do not turn a successful apply into an error. A dead
    // worker is respawned from disk, and a live one that could not be told must be flagged.
    return [`could not invalidate the worker's script versions: ${e instanceof Error ? e.message : String(e)}`];
  }
}

function refuseIfReadOnly(deps: ApplyDeps, what: string): void {
  if (deps.io.isReadOnly()) throw new ReadOnlyViolationError(what);
}

export function stagePreview(deps: ApplyDeps, preview: EditPreview): EditPreview {
  deps.store.stage(preview);
  return preview;
}

export async function commitEdit(deps: ApplyDeps, editId: string): Promise<ApplyResult> {
  // Refuse BEFORE the store touches anything: the editId stays staged and no file is read or written.
  refuseIfReadOnly(deps, `edit ${editId}`);
  try {
    const r = deps.store.commit(editId, deps.io);
    return { ...r, warnings: await invalidate(deps, r.files) };
  } catch (e) {
    // A partial write touched files (then restored them): the worker must not keep pre-restore versions.
    if (e instanceof PartialWriteError) await invalidate(deps, [...e.wrote, e.failedAt]);
    throw e;
  }
}

function recordFiles(records: UndoRecord[], pick: (r: UndoRecord[]) => UndoRecord | undefined): string[] {
  return pick(records)?.files.map((f) => f.fileName) ?? [];
}

export async function revertLastEdit(deps: ApplyDeps): Promise<ApplyResult> {
  refuseIfReadOnly(deps, 'the last apply (revert)');
  const files = recordFiles(deps.store.snapshotUndo(), (r) => r[r.length - 1]);
  return revertWith(deps, files, () => deps.store.revertLast(deps.io));
}

export async function revertEditBySequence(deps: ApplyDeps, sequence: number): Promise<ApplyResult> {
  refuseIfReadOnly(deps, `apply #${sequence} (revert)`);
  const files = recordFiles(deps.store.snapshotUndo(), (r) => r.find((x) => x.sequence === sequence));
  return revertWith(deps, files, () => deps.store.revertBySequence(sequence, deps.io));
}

async function revertWith(deps: ApplyDeps, files: string[], run: () => number): Promise<ApplyResult> {
  try {
    const sequence = run();
    return { sequence, files, warnings: await invalidate(deps, files) };
  } catch (e) {
    // A failed revert may have written (and partially rolled forward) some of these files.
    if (e instanceof RevertFailedError) await invalidate(deps, files);
    throw e;
  }
}

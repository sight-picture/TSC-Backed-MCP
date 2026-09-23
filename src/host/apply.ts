import { ReadOnlyViolationError } from '../core/read-only.js';
import { diagnosticsDelta } from '../core/diagnostics-delta.js';
import { pathKey } from '../core/paths.js';
import type { Diagnostic, EditPreview, UndoRecord } from '../core/types.js';
import { PartialWriteError, RevertFailedError, type EditIo, type EditStore } from './edit-store.js';
import type { Supervisor } from './supervisor.js';
import { saveUndoState } from './undo-store.js';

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
  /** When set, every successful commit/revert persists the undo state keyed by this path (host/undo-store.ts). */
  configPath?: string;
};

/**
 * Persists the store's undo stack + sequence counter after a successful commit/revert; a no-op
 * without `configPath`. Returns the persist warnings (`[]` when it succeeded or was a no-op) so a
 * failed persist reaches the caller's `ApplyResult.warnings` instead of being swallowed.
 */
function persistUndoState(deps: ApplyDeps): string[] {
  if (deps.configPath === undefined) return [];
  return saveUndoState(deps.configPath, deps.store.snapshotUndo(), deps.store.seq);
}

export type DiagnosticsDelta = { added: Diagnostic[]; removed: Diagnostic[] };

// `diagnosticsDelta` is set by rename_apply only (against the preview's diagnosticsBefore); it is
// null when the after-diagnostics could not be obtained (a warning says why) and absent on reverts.
export type ApplyResult = { sequence: number; files: string[]; warnings: string[]; diagnosticsDelta?: DiagnosticsDelta | null };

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

// The "after" half of diagnosticsDelta, asked of the worker for the files just written. Never throws:
// the disk change already happened, so a failure here is a warning plus a null delta.
async function deltaAgainst(
  deps: ApplyDeps,
  files: string[],
  before: Diagnostic[],
): Promise<{ delta: DiagnosticsDelta | null; warnings: string[] }> {
  try {
    const r = await deps.supervisor.request<{ diagnostics: Diagnostic[]; unchecked?: string[] }>(deps.workspaceId, {
      kind: 'diagnostics',
      fileNames: files,
    });
    // A file that could not be checked (no owner, or its owner's tsconfig is broken) was not
    // re-checked: leave its "before" out too, or its old diagnostics would all read as removed.
    const skip = new Set((r.unchecked ?? []).map(pathKey));
    const comparable = before.filter((d) => !skip.has(pathKey(d.file)));
    const warnings =
      skip.size > 0 ? [`diagnosticsDelta excludes files that could not be checked (no healthy project owns them): ${[...(r.unchecked ?? [])].join(', ')}`] : [];
    return { delta: diagnosticsDelta(comparable, r.diagnostics), warnings };
  } catch (e) {
    return {
      delta: null,
      warnings: [`could not compute diagnosticsDelta (diagnostics query failed): ${e instanceof Error ? e.message : String(e)}`],
    };
  }
}

export async function commitEdit(deps: ApplyDeps, editId: string): Promise<ApplyResult> {
  // Refuse BEFORE the store touches anything: the editId stays staged and no file is read or written.
  refuseIfReadOnly(deps, `edit ${editId}`);
  try {
    const { diagnosticsBefore, evicted, ...r } = deps.store.commit(editId, deps.io);
    const persistWarnings = persistUndoState(deps);
    const evictionWarning = evicted > 0 ? [`evicted ${evicted} undo record(s) to stay within the undo cap`] : [];
    const invalidateWarnings = await invalidate(deps, r.files); // the worker must see the new text BEFORE it is asked about it
    // A worker that could not be told about the write may serve pre-edit text: no delta beats a wrong one.
    if (invalidateWarnings.length > 0) {
      return { ...r, warnings: [...persistWarnings, ...evictionWarning, ...invalidateWarnings], diagnosticsDelta: null };
    }
    const { delta, warnings: deltaWarnings } = await deltaAgainst(deps, r.files, diagnosticsBefore);
    return {
      ...r,
      warnings: [...persistWarnings, ...evictionWarning, ...invalidateWarnings, ...deltaWarnings],
      diagnosticsDelta: delta,
    };
  } catch (e) {
    // A partial write touched files (then restored them): the worker must not keep pre-restore versions.
    if (e instanceof PartialWriteError) await invalidate(deps, [...e.wrote, e.failedAt]);
    throw e;
  }
}

function recordFileNames(rec: UndoRecord | undefined): string[] {
  return rec?.files.map((f) => f.fileName) ?? [];
}

export async function revertLastEdit(deps: ApplyDeps): Promise<ApplyResult> {
  refuseIfReadOnly(deps, 'the last apply (revert)');
  const files = recordFileNames(deps.store.peekLast());
  return revertWith(deps, files, () => deps.store.revertLast(deps.io));
}

export async function revertEditBySequence(deps: ApplyDeps, sequence: number): Promise<ApplyResult> {
  refuseIfReadOnly(deps, `apply #${sequence} (revert)`);
  const files = recordFileNames(deps.store.peekBySequence(sequence));
  return revertWith(deps, files, () => deps.store.revertBySequence(sequence, deps.io));
}

async function revertWith(deps: ApplyDeps, files: string[], run: () => number): Promise<ApplyResult> {
  try {
    const sequence = run();
    const persistWarnings = persistUndoState(deps);
    return { sequence, files, warnings: [...persistWarnings, ...(await invalidate(deps, files))] };
  } catch (e) {
    // A failed revert may have written (and partially rolled forward) some of these files.
    if (e instanceof RevertFailedError) await invalidate(deps, files);
    throw e;
  }
}

/** `commitEditWithVerify`'s result: a normal `ApplyResult` plus whether it auto-reverted and, if so, why. */
export type VerifyResult = ApplyResult & { reverted: boolean; addedDiagnostics?: Diagnostic[] };

/**
 * Commits an edit, then checks the diagnosticsDelta `commitEdit` already computes: a `null` delta
 * (the after-diagnostics could not be trusted — see `deltaAgainst`/`invalidate` above) is never
 * auto-reverted ("no delta beats a wrong one"), so verification is skipped and the edit stays
 * applied. A delta with `added.length > 0` reverts the just-applied edit by its sequence (reusing
 * the normal revert path, including its own worker invalidation) and reports the no-op instead of
 * leaving a broken tree applied.
 */
export async function commitEditWithVerify(deps: ApplyDeps, editId: string): Promise<VerifyResult> {
  const r = await commitEdit(deps, editId);
  const delta = r.diagnosticsDelta;
  if (delta == null) {
    return {
      ...r,
      reverted: false,
      warnings: [...r.warnings, 'apply_with_verify: diagnosticsDelta unavailable, skipping verification (edit stays applied)'],
    };
  }
  if (delta.added.length > 0) {
    const reverted = await revertEditBySequence(deps, r.sequence);
    return {
      sequence: reverted.sequence,
      files: reverted.files,
      warnings: [...r.warnings, ...reverted.warnings],
      reverted: true,
      addedDiagnostics: delta.added,
    };
  }
  return { ...r, reverted: false };
}

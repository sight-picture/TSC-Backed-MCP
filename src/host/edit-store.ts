import { InvalidArgumentError } from '../core/request-errors.js';
import { applyChanges } from '../core/splice.js';
import { hashContent } from '../core/hash.js';
import { PathEscapeError } from '../core/paths.js';
import { UnsupportedEncodingError } from '../core/source-text.js';
import type { Diagnostic, EditPreview, UndoRecord } from '../core/types.js';

export type EditIo = { read(f: string): string; write(f: string, c: string): void };

export class PreconditionDriftError extends Error {
  /** `unreadable` is the subset of `drifted` that could not be read at all (e.g. deleted by a peer). */
  constructor(
    readonly drifted: string[],
    readonly unreadable: string[] = [],
  ) {
    super(
      `Refusing to apply: ${drifted.length} file(s) changed or unreadable since preview: ${drifted.join(', ')}` +
        (unreadable.length > 0 ? ` (unreadable: ${unreadable.join(', ')})` : ''),
    );
    this.name = 'PreconditionDriftError';
  }
}

export class PartialWriteError extends Error {
  /**
   * Restore attempts cover every written file plus the file whose write threw
   * (it may be truncated): attempted = wrote.length + 1.
   */
  constructor(
    readonly wrote: string[],
    readonly failedAt: string,
    cause: unknown,
    readonly revertFailed: string[] = [],
    readonly revertCauses: Record<string, unknown> = {},
  ) {
    const attempted = wrote.length + 1;
    super(
      revertFailed.length === 0
        ? `Write failed at ${failedAt}; restored ${attempted} of ${attempted} file(s) (${wrote.length} written + the failing file). Cause: ${String(cause)}`
        : `Write failed at ${failedAt} and the tree could not be fully restored: restored ` +
            `${attempted - revertFailed.length} of ${attempted} file(s); ${revertFailed.length} could not be restored ` +
            `and may be left modified or truncated: ${revertFailed.join(', ')}. Cause: ${String(cause)}`,
    );
    this.name = 'PartialWriteError';
  }
}

export class RevertConflictError extends Error {
  /**
   * `superseded` is the subset of `conflicted` that DOES hold this record's pre-edit content, but
   * where a later undo record also lists the file — so the content is attributable to that later
   * apply rather than to a failed revert of this record, and is not safe to treat as already-undone.
   */
  constructor(
    readonly conflicted: string[],
    readonly superseded: string[] = [],
  ) {
    super(
      `Refusing to revert: ${conflicted.length} file(s) cannot be safely reverted by this record: ` +
        `${conflicted.join(', ')}. Nothing was touched.` +
        (superseded.length > 0
          ? ` (superseded: ${superseded.join(', ')} — at this record's pre-edit content, but a later apply ` +
            `also edited them, so that content is not this record's to undo; revert newest-first.)`
          : ''),
    );
    this.name = 'RevertConflictError';
  }
}

export class RevertFailedError extends Error {
  /**
   * @param failedAt     file whose revert write threw
   * @param rolledForward files successfully returned to post-edit content
   * @param stuck        files that could NOT be rolled forward (may be left at pre-edit, or truncated)
   * @param causes       caught error per fileName (revert cause for failedAt, roll-forward cause for others)
   */
  constructor(
    readonly failedAt: string,
    readonly rolledForward: string[],
    readonly stuck: string[],
    readonly causes: Record<string, unknown>,
  ) {
    super(
      `Revert failed at ${failedAt}: ${String(causes[failedAt])}. The undo record is kept. ` +
        (stuck.length === 0
          ? 'All touched files were restored to their post-edit content.'
          : `Roll-forward also failed for ${stuck.join(', ')}; those files may be left modified or truncated.`),
    );
    this.name = 'RevertFailedError';
  }
}

/**
 * Why `commit` has no staged preview for an editId:
 * - `evicted`  — pushed out by the `MAX_STAGED_PREVIEWS` cap before it was applied;
 * - `consumed` — already taken by an earlier `commit` (applied, or refused e.g. on drift);
 * - `unknown`  — never staged in this store, or its tombstone aged out of `MAX_EDITID_TOMBSTONES`.
 */
export type UnknownEditIdReason = 'evicted' | 'consumed' | 'unknown';

function unknownEditIdDetail(reason: UnknownEditIdReason): string {
  switch (reason) {
    case 'evicted':
      return `evicted: only the newest ${MAX_STAGED_PREVIEWS} unapplied previews are kept`;
    case 'consumed':
      return 'consumed: an earlier apply already used it (applied or refused)';
    case 'unknown':
      return 'never issued by this workspace, or too old to remember';
  }
}

export class NothingToRevertError extends Error {
  constructor() {
    super('Nothing to revert.');
    this.name = 'NothingToRevertError';
  }
}

export class UnknownApplySequenceError extends Error {
  constructor(readonly sequence: number) {
    super(`No applied edit with sequence ${sequence}`);
    this.name = 'UnknownApplySequenceError';
  }
}

export class UnknownEditIdError extends Error {
  constructor(
    readonly editId: string,
    readonly reason: UnknownEditIdReason,
  ) {
    // Keep the `unknown editId: <id>` prefix: callers and tests match on it.
    super(`unknown editId: ${editId} (${unknownEditIdDetail(reason)}). Re-run the producing preview (rename_preview for renames) for a fresh editId.`);
    this.name = 'UnknownEditIdError';
  }
}

/** Staged-but-never-applied previews kept per store; the oldest is evicted first. */
export const MAX_STAGED_PREVIEWS = 25;

/** EditIds remembered as evicted/consumed so `commit` can say why an id is gone; the oldest is forgotten first. */
export const MAX_EDITID_TOMBSTONES = 100;

/**
 * Undo records kept per store, and the cap on their total retained text (`before` + `after` for
 * every file, summed across every record). Whichever cap is hit first evicts the oldest record(s)
 * on the next `commit()`; the eviction count is reported via `commit()`'s `evicted` field. Generous
 * defaults: evicting a still-wanted undo record is a worse failure mode than a slightly larger
 * memory footprint.
 */
export const MAX_UNDO_RECORDS = 50;
export const MAX_UNDO_BYTES = 20 * 1024 * 1024; // 20 MB of before+after text, summed across all records

/** Sum of before+after text length for every file in one undo record. */
function recordBytes(r: UndoRecord): number {
  return r.files.reduce((sum, f) => sum + f.before.length + f.after.length, 0);
}

const EDIT_OPERATIONS = ['rename', 'organize_imports', 'remove_unused_imports', 'code_fix', 'fix_all', 'add_import', 'refactor', 'extract_method', 'extract_variable', 'format_document', 'format_range'] as const;
export type EditOperation = typeof EDIT_OPERATIONS[number];
export type StagedEditPreview = EditPreview & { operation: EditOperation };

export class EditStore {
  #staged = new Map<string, EditPreview>();
  /** Insertion-ordered (FIFO) record of editIds that left `#staged`, bounded by `MAX_EDITID_TOMBSTONES`. */
  #tombstones = new Map<string, 'evicted' | 'consumed'>();
  #undo: UndoRecord[];
  #seq: number;

  /**
   * One store per workspace: staged previews and the undo stack never cross workspaces.
   * `initialUndo` restores JSON-persisted records (see snapshotUndo). `initialSeq`, when given,
   * restores the persisted counter directly instead of re-deriving it from `initialUndo`'s max:
   * a reverted record is spliced out of `initialUndo` (see #revert) without touching the counter
   * that issued it, so re-deriving from a record set that already lost its highest sequence would
   * recompute a LOWER value and risk reissuing a sequence number already handed out.
   */
  constructor(
    readonly workspaceId: string,
    initialUndo: readonly UndoRecord[] = [],
    initialSeq?: number,
  ) {
    this.#undo = structuredClone([...initialUndo]);
    this.#seq = initialSeq ?? this.#undo.reduce((m, r) => Math.max(m, r.sequence), 0);
  }

  /** The current sequence counter (the high-water mark of sequences ever issued, not just those still in `#undo`). */
  get seq(): number {
    return this.#seq;
  }

  /** EditIds staged and not yet consumed or evicted: what the worker keeps its projects pinned for. */
  liveEditIds(): string[] {
    return [...this.#staged.keys()];
  }

  /** Deep copy of the undo stack; plain JSON data (before/after are file text). */
  snapshotUndo(): UndoRecord[] {
    return structuredClone(this.#undo);
  }

  stage(p: EditPreview): void {
    if (p.workspaceId !== this.workspaceId) {
      throw new Error(
        `Refusing to stage: preview ${p.editId} belongs to workspace ${p.workspaceId}, this store is bound to ${this.workspaceId}`,
      );
    }
    const affected = new Set(p.affectedFiles);
    const seen = new Set<string>();
    for (const fc of p.fileChanges) {
      if (seen.has(fc.fileName)) throw new Error(`Refusing to stage: duplicate fileChange for ${fc.fileName}`);
      seen.add(fc.fileName);
      if (!affected.has(fc.fileName)) {
        throw new Error(`Refusing to stage: ${fc.fileName} is not in affectedFiles`);
      }
      if (!Object.hasOwn(p.preconditions, fc.fileName)) {
        throw new Error(`Refusing to stage: ${fc.fileName} has no precondition (unguarded write)`);
      }
    }
    // Clone after validation so later mutation of the caller's object cannot alter what commit applies.
    this.#staged.delete(p.editId); // re-staging refreshes recency instead of counting twice
    this.#tombstones.delete(p.editId); // a re-staged id is live again
    this.#staged.set(p.editId, structuredClone(p));
    // Previews are read-only-callable, so abandoned previews would otherwise pile up: keep the newest.
    while (this.#staged.size > MAX_STAGED_PREVIEWS) {
      const oldest = this.#staged.keys().next().value;
      if (oldest === undefined) break; // never true while size > 0, but keeps this loop provably terminating
      this.#staged.delete(oldest);
      this.#tombstone(oldest, 'evicted');
    }
  }

  #requirePreview(editId: string): EditPreview {
    const preview = this.#staged.get(editId);
    if (!preview) throw new UnknownEditIdError(editId, this.#tombstones.get(editId) ?? 'unknown');
    return preview;
  }

  /** A paired apply checks authority synchronously, before commit consumes or reads the edit. */
  requireOperation(editId: string, expected: EditOperation): void {
    const preview = this.#requirePreview(editId);
    if (!('operation' in preview) || !EDIT_OPERATIONS.some(op => preview.operation === op)) {
      throw new InvalidArgumentError('The edit has no trusted producing operation; use its producing preview again');
    }
    if (preview.operation !== expected) {
      throw new InvalidArgumentError('This edit requires ' + preview.operation + '_apply or apply_with_verify');
    }
  }

  #tombstone(editId: string, reason: 'evicted' | 'consumed'): void {
    this.#tombstones.delete(editId); // re-insert so the newest tombstone is the last one forgotten
    this.#tombstones.set(editId, reason);
    while (this.#tombstones.size > MAX_EDITID_TOMBSTONES) {
      const oldest = this.#tombstones.keys().next().value;
      if (oldest === undefined) break; // never true while size > 0, but keeps this loop provably terminating
      this.#tombstones.delete(oldest);
    }
  }

  /** Direct reference to the most recent undo record (no clone); callers must not mutate it. */
  peekLast(): UndoRecord | undefined {
    return this.#undo[this.#undo.length - 1];
  }

  /** Direct reference to the undo record for a given sequence (no clone); callers must not mutate it. */
  peekBySequence(sequence: number): UndoRecord | undefined {
    return this.#undo.find((r) => r.sequence === sequence);
  }

  /**
   * `diagnosticsBefore` is the staged preview's, returned here because the editId is consumed by
   * the commit. `evicted` is the number of oldest undo records dropped to stay within
   * `MAX_UNDO_RECORDS`/`MAX_UNDO_BYTES` (0 when nothing was evicted).
   */
  commit(
    editId: string,
    io: EditIo,
  ): { sequence: number; files: string[]; diagnosticsBefore: Diagnostic[]; evicted: number } {
    const p = this.#requirePreview(editId);
    // Every outcome below consumes the editId: a preview that no longer describes reality must not be retried.
    this.#staged.delete(editId);
    this.#tombstone(editId, 'consumed');

    // Read each guarded file exactly once; the hash-verified text is the `before` we splice and undo to.
    const current = new Map<string, string>();
    const drifted: string[] = [];
    const unreadable: string[] = [];
    for (const [f, h] of Object.entries(p.preconditions)) {
      try {
        const text = io.read(f);
        current.set(f, text);
        if (hashContent(text) !== h) drifted.push(f);
      } catch (err) {
        // A path escape is a security refusal, not drift: never launder it into a retryable-looking drift error.
        if (err instanceof PathEscapeError) throw err;
        // Likewise an unsupported encoding: the file is readable and unchanged, so reporting drift
        // would be false AND unfixable — re-previewing reproduces it forever. Surface the real cause.
        if (err instanceof UnsupportedEncodingError) throw err;
        drifted.push(f); // unreadable (e.g. deleted by a peer) == drifted
        unreadable.push(f);
      }
    }
    if (drifted.length > 0) throw new PreconditionDriftError(drifted, unreadable);

    // Compute every new content before writing anything: a bad span must fail with zero writes.
    const plan = p.fileChanges.map((fc) => {
      const before = current.get(fc.fileName);
      // Unreachable: stage() rejects any fileChange without a precondition, and every precondition
      // was read into `current` above or threw PreconditionDriftError. Explicit so a future change
      // to either invariant fails loudly instead of splicing `undefined`.
      if (before === undefined) {
        throw new Error(`internal: ${fc.fileName} has no verified precondition read`);
      }
      return { fileName: fc.fileName, before, next: applyChanges(before, fc.textChanges) };
    });

    const wrote: string[] = [];
    for (const [i, step] of plan.entries()) {
      try {
        io.write(step.fileName, step.next);
        wrote.push(step.fileName);
      } catch (cause) {
        // A half-edited tree is worse than either outcome: restore everything written, plus the file
        // whose write threw (it may be truncated). Writes run in plan order, so `plan.slice(0, i + 1)`
        // is exactly the written files followed by this one. Each restore is independent.
        const revertFailed: string[] = [];
        const revertCauses: Record<string, unknown> = {};
        for (const s of plan.slice(0, i + 1)) {
          try {
            io.write(s.fileName, s.before);
          } catch (restoreCause) {
            // A restore that throws is only a problem if the file is not already at its pre-edit
            // content (e.g. a read-only file whose forward write was refused before touching it).
            // Verify by content: never report "could not be restored" for an intact file.
            let intact = false;
            try {
              intact = io.read(s.fileName) === s.before;
            } catch {
              /* unreadable: treat as unrestored */
            }
            if (!intact) {
              revertFailed.push(s.fileName);
              revertCauses[s.fileName] = restoreCause;
            }
          }
        }
        throw new PartialWriteError(wrote, step.fileName, cause, revertFailed, revertCauses);
      }
    }

    const sequence = ++this.#seq;
    this.#undo.push({
      sequence,
      files: plan.map((s) => ({ fileName: s.fileName, before: s.before, after: s.next })),
    });

    let evicted = 0;
    let totalBytes = this.#undo.reduce((sum, r) => sum + recordBytes(r), 0);
    while (this.#undo.length > MAX_UNDO_RECORDS || totalBytes > MAX_UNDO_BYTES) {
      const oldest = this.#undo.shift();
      if (!oldest) break; // never true in practice (we just pushed one), but keeps this loop provably terminating
      totalBytes -= recordBytes(oldest);
      evicted++;
    }

    return { sequence, files: wrote, diagnosticsBefore: p.diagnosticsBefore, evicted };
  }

  revertLast(io: EditIo): number {
    const rec = this.#undo[this.#undo.length - 1];
    if (!rec) throw new NothingToRevertError();
    this.#revert(rec, io);
    return rec.sequence;
  }

  revertBySequence(sequence: number, io: EditIo): number {
    const rec = this.#undo.find((r) => r.sequence === sequence);
    if (!rec) throw new UnknownApplySequenceError(sequence);
    this.#revert(rec, io);
    return rec.sequence;
  }

  /**
   * Verify-all-then-write. The record is dropped only after every file was restored.
   * A file already at its pre-edit content is satisfied and skipped ONLY when no later undo record
   * lists it: otherwise that content was produced by the later apply, not by an earlier doubly-failed
   * revert of this record, and skipping it would drop this record while leaving the later apply's
   * output on disk and unreachable (a following revertLast would resurrect the edit just undone).
   * Such a file is `superseded` -> conflict; the safe recovery is to revert newest-first.
   * A file matching neither post- nor pre-edit content is a conflict.
   */
  #revert(rec: UndoRecord, io: EditIo): void {
    const laterFiles = new Set<string>();
    for (const r of this.#undo) {
      if (r.sequence > rec.sequence) for (const f of r.files) laterFiles.add(f.fileName);
    }

    const conflicted: string[] = [];
    const superseded: string[] = [];
    const toWrite: UndoRecord['files'] = [];
    for (const f of rec.files) {
      try {
        const h = hashContent(io.read(f.fileName));
        if (h === hashContent(f.after)) toWrite.push(f);
        else if (h !== hashContent(f.before)) conflicted.push(f.fileName);
        else if (laterFiles.has(f.fileName)) {
          conflicted.push(f.fileName);
          superseded.push(f.fileName);
        }
      } catch (err) {
        // A path escape is a security refusal, not a conflict: never launder it into a retryable-looking
        // RevertConflictError (mirrors commit()'s precondition-read guard).
        if (err instanceof PathEscapeError) throw err;
        // An unsupported encoding is not a conflict: the file is readable, it simply is not text
        // this server can speak. Surface it rather than laundering it into a retry-forever conflict.
        if (err instanceof UnsupportedEncodingError) throw err;
        conflicted.push(f.fileName);
      }
    }
    if (conflicted.length > 0) throw new RevertConflictError(conflicted, superseded);

    const done: UndoRecord['files'] = [];
    for (const f of toWrite) {
      try {
        io.write(f.fileName, f.before);
        done.push(f);
      } catch (cause) {
        // Roll forward to the post-edit state (incl. the file that just failed; it may be truncated).
        const causes: Record<string, unknown> = { [f.fileName]: cause };
        const rolledForward: string[] = [];
        const stuck: string[] = [];
        for (const g of [...done, f]) {
          try {
            io.write(g.fileName, g.after);
            rolledForward.push(g.fileName);
          } catch (rollCause) {
            stuck.push(g.fileName);
            if (!(g.fileName in causes)) causes[g.fileName] = rollCause;
          }
        }
        throw new RevertFailedError(f.fileName, rolledForward, stuck, causes);
      }
    }
    this.#undo.splice(this.#undo.indexOf(rec), 1);
  }
}

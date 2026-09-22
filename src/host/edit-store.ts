import { applyChanges } from '../core/splice.js';
import { hashContent } from '../core/hash.js';
import { PathEscapeError } from '../core/paths.js';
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
  constructor(readonly conflicted: string[]) {
    super(
      `Refusing to revert: ${conflicted.length} file(s) match neither the content this apply wrote nor the ` +
        `pre-edit content (changed or unreadable): ${conflicted.join(', ')}. Nothing was touched.`,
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

/** Staged-but-never-applied previews kept per store; the oldest is evicted first. */
export const MAX_STAGED_PREVIEWS = 25;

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

export class EditStore {
  #staged = new Map<string, EditPreview>();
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
    this.#staged.set(p.editId, structuredClone(p));
    // rename_preview is read-only-callable, so abandoned previews would otherwise pile up: keep the newest.
    while (this.#staged.size > MAX_STAGED_PREVIEWS) this.#staged.delete(this.#staged.keys().next().value!);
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
    const p = this.#staged.get(editId);
    if (!p) throw new Error(`unknown editId: ${editId}`);
    // Every outcome below consumes the editId: a preview that no longer describes reality must not be retried.
    this.#staged.delete(editId);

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
        drifted.push(f); // unreadable (e.g. deleted by a peer) == drifted
        unreadable.push(f);
      }
    }
    if (drifted.length > 0) throw new PreconditionDriftError(drifted, unreadable);

    // Compute every new content before writing anything: a bad span must fail with zero writes.
    const plan = p.fileChanges.map((fc) => {
      const before = current.get(fc.fileName)!;
      return { fileName: fc.fileName, before, next: applyChanges(before, fc.textChanges) };
    });

    const wrote: string[] = [];
    let failing: string | undefined;
    try {
      for (const step of plan) {
        failing = step.fileName;
        io.write(step.fileName, step.next);
        wrote.push(step.fileName);
      }
    } catch (cause) {
      // A half-edited tree is worse than either outcome: restore everything written, plus the file
      // whose write threw (it may be truncated). Each restore is independent.
      const revertFailed: string[] = [];
      const revertCauses: Record<string, unknown> = {};
      for (const f of [...wrote, failing!]) {
        const before = plan.find((s) => s.fileName === f)!.before;
        try {
          io.write(f, before);
        } catch (restoreCause) {
          // A restore that throws is only a problem if the file is not already at its pre-edit
          // content (e.g. a read-only file whose forward write was refused before touching it).
          // Verify by content: never report "could not be restored" for an intact file.
          let intact = false;
          try {
            intact = io.read(f) === before;
          } catch {
            /* unreadable: treat as unrestored */
          }
          if (!intact) {
            revertFailed.push(f);
            revertCauses[f] = restoreCause;
          }
        }
      }
      throw new PartialWriteError(wrote, failing!, cause, revertFailed, revertCauses);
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
    if (!rec) throw new Error('Nothing to revert.');
    this.#revert(rec, io);
    return rec.sequence;
  }

  revertBySequence(sequence: number, io: EditIo): number {
    const rec = this.#undo.find((r) => r.sequence === sequence);
    if (!rec) throw new Error(`No applied edit with sequence ${sequence}`);
    this.#revert(rec, io);
    return rec.sequence;
  }

  /**
   * Verify-all-then-write. The record is dropped only after every file was restored.
   * A file already at its pre-edit content (left there by an earlier doubly-failed revert)
   * is satisfied and skipped; a file matching neither post- nor pre-edit content is a conflict.
   */
  #revert(rec: UndoRecord, io: EditIo): void {
    const conflicted: string[] = [];
    const toWrite: UndoRecord['files'] = [];
    for (const f of rec.files) {
      try {
        const h = hashContent(io.read(f.fileName));
        if (h === hashContent(f.after)) toWrite.push(f);
        else if (h !== hashContent(f.before)) conflicted.push(f.fileName);
      } catch {
        conflicted.push(f.fileName);
      }
    }
    if (conflicted.length > 0) throw new RevertConflictError(conflicted);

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

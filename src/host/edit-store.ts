import { applyChanges } from '../core/splice.js';
import { hashContent } from '../core/hash.js';
import type { EditPreview, UndoRecord } from '../core/types.js';

export type EditIo = { read(f: string): string; write(f: string, c: string): void };

export class PreconditionDriftError extends Error {
  constructor(readonly drifted: string[]) {
    super(`Refusing to apply: ${drifted.length} file(s) changed since preview: ${drifted.join(', ')}`);
    this.name = 'PreconditionDriftError';
  }
}

export class PartialWriteError extends Error {
  constructor(
    readonly wrote: string[],
    readonly failedAt: string,
    cause: unknown,
    readonly revertFailed: string[] = [],
  ) {
    super(
      revertFailed.length === 0
        ? `Write failed at ${failedAt}; reverted ${wrote.length} already-written file(s). Cause: ${String(cause)}`
        : `Write failed at ${failedAt} and the tree could not be fully restored: ` +
            `${revertFailed.length} file(s) could not be restored and may be left modified or truncated: ` +
            `${revertFailed.join(', ')}. Cause: ${String(cause)}`,
    );
    this.name = 'PartialWriteError';
  }
}

export class RevertConflictError extends Error {
  constructor(readonly conflicted: string[]) {
    super(
      `Refusing to revert: ${conflicted.length} file(s) no longer match the content this apply wrote ` +
        `(changed or unreadable): ${conflicted.join(', ')}. Nothing was touched.`,
    );
    this.name = 'RevertConflictError';
  }
}

export class EditStore {
  #staged = new Map<string, EditPreview>();
  #undo: UndoRecord[] = [];
  // Post-edit text per sequence, kept only to roll forward after a failed revert
  // (UndoRecord stores just its hash).
  #afterText = new Map<number, Map<string, string>>();
  #seq = 0;

  stage(p: EditPreview): void {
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
    this.#staged.set(p.editId, p);
  }

  commit(editId: string, io: EditIo): { sequence: number; files: string[] } {
    const p = this.#staged.get(editId);
    if (!p) throw new Error(`unknown editId: ${editId}`);
    // Every outcome below consumes the editId: a preview that no longer describes reality must not be retried.
    this.#staged.delete(editId);

    // Read each guarded file exactly once; the hash-verified text is the `before` we splice and undo to.
    const current = new Map<string, string>();
    const drifted: string[] = [];
    for (const [f, h] of Object.entries(p.preconditions)) {
      try {
        const text = io.read(f);
        current.set(f, text);
        if (hashContent(text) !== h) drifted.push(f);
      } catch {
        drifted.push(f); // unreadable (e.g. deleted by a peer) == drifted
      }
    }
    if (drifted.length > 0) throw new PreconditionDriftError(drifted);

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
      for (const f of [...wrote, failing!]) {
        try {
          io.write(f, plan.find((s) => s.fileName === f)!.before);
        } catch {
          revertFailed.push(f);
        }
      }
      throw new PartialWriteError(wrote, failing!, cause, revertFailed);
    }

    const sequence = ++this.#seq;
    this.#undo.push({
      sequence,
      files: plan.map((s) => ({ fileName: s.fileName, before: s.before, after: hashContent(s.next) })),
    });
    this.#afterText.set(sequence, new Map(plan.map((s) => [s.fileName, s.next])));
    return { sequence, files: wrote };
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

  /** Verify-all-then-write. The record is dropped only after every file was restored. */
  #revert(rec: UndoRecord, io: EditIo): void {
    const conflicted: string[] = [];
    for (const f of rec.files) {
      try {
        if (hashContent(io.read(f.fileName)) !== f.after) conflicted.push(f.fileName);
      } catch {
        conflicted.push(f.fileName);
      }
    }
    if (conflicted.length > 0) throw new RevertConflictError(conflicted);

    const after = this.#afterText.get(rec.sequence)!;
    const done: string[] = [];
    for (const f of rec.files) {
      try {
        io.write(f.fileName, f.before);
        done.push(f.fileName);
      } catch (cause) {
        // Roll forward to the post-edit state (incl. the file that just failed; it may be truncated).
        const stuck: string[] = [];
        for (const g of [...done, f.fileName]) {
          try {
            io.write(g, after.get(g)!);
          } catch {
            stuck.push(g);
          }
        }
        throw new Error(
          `Revert failed at ${f.fileName}: ${String(cause)}. ` +
            (stuck.length === 0
              ? 'Files were restored to their post-edit content; the undo record is kept.'
              : `Roll-forward also failed for: ${stuck.join(', ')} (may be left modified or truncated); the undo record is kept.`),
        );
      }
    }
    this.#undo.splice(this.#undo.indexOf(rec), 1);
    this.#afterText.delete(rec.sequence);
  }
}

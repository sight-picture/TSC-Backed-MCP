# undo-persist-scratchpad — Persist undo records to the session scratchpad

**row:** `undo-persist-scratchpad` · **pri:** `High` · **size:** `M`

## Anchors

- `src/host/edit-store.ts`
- `src/host/runtime.ts`
- `src/host/undo-store.ts` (new)
- `test/edit-store.test.ts`

## Acceptance

- [ ] Undo records survive a server restart within the same session directory
- [ ] Restored records keep their sequence numbers; a fresh store never reissues one already handed out
- [ ] Nothing is written inside the workspace repo (design l.254)

## Evidence

- Undo lives in process memory only (EditStore); design l.254 requires the session scratchpad. UndoRecord is already JSON-serialisable (test covers a round trip); the sequence counter is not persisted. — whole-branch review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.

## Context

EditStore.snapshotUndo()/initialUndo exist as the seam. Known trap: initialUndo sets the counter to the max restored sequence, so a snapshot taken after reverting the newest apply can reissue a sequence — persist the counter itself.

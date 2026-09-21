# undo-history-bounds — Bound undo history and stop cloning it to peek

**row:** `undo-history-bounds` · **pri:** `Medium` · **size:** `M`

## Anchors

- `src/host/edit-store.ts`
- `src/host/apply.ts`
- `test/edit-store.test.ts`

## Acceptance

- [ ] Undo depth and total retained bytes are capped with an explicit, reported eviction rule
- [ ] apply.ts reads one record's file names without cloning the stack

## Evidence

- Unbounded #undo growth in a long session; O(stack) clone per revert. — inline-phase review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.

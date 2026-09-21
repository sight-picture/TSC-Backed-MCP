# edit-store-cleanup — Tidy EditStore

**row:** `edit-store-cleanup` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/host/edit-store.ts`
- `test/edit-store.test.ts`

## Acceptance

- [ ] No non-null assertions remain in commit
- [ ] The out-of-order retry corner has an explicit test and decision

## Evidence

- Deferred minors from the Task 11 reviews. — whole-branch review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.

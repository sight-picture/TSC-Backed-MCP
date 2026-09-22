# evicted-editid-message — Say why an editId is unknown

**row:** `evicted-editid-message` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/host/edit-store.ts`
- `test/edit-store.test.ts`

## Acceptance

- [ ] The error distinguishes evicted, consumed and never-issued ids (a small tombstone set is enough)

## Evidence

- Reviewer finding. — inline-fix re-review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.

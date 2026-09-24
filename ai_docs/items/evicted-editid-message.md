# evicted-editid-message — Say why an editId is unknown

**row:** `evicted-editid-message` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/host/edit-store.ts`
- `test/edit-store.test.ts`

## Acceptance

- [ ] The error distinguishes evicted, consumed and never-issued ids (a small tombstone set is enough)

## Evidence

- Reviewer finding. — inline-fix re-review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.
Field test 2026-09-24: a PreconditionDriftError refusal also consumes the editId — retrying the same editId then reads 'Error: unknown editId: <id>' with no hint that the preview was discarded by the drift refusal. Sibling edit-store.ts errors 'Nothing to revert.' and 'No applied edit with sequence 99' are bare Errors with no code either.

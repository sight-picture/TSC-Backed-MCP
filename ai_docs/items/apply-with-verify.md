# apply-with-verify — Add apply_with_verify

**row:** `apply-with-verify` · **pri:** `Medium` · **size:** `M`

## Anchors

- `src/tools/rename.ts`
- `src/host/apply.ts`
- `src/tools/catalog.ts`
- `test/rename.test.ts`

## Acceptance

- [ ] A rename that introduces an error is reverted and reported as a no-op
- [ ] A clean rename stays applied

## Evidence

- Spec: apply_with_verify makes the failure mode a no-op rather than a broken tree. — inline-phase review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.

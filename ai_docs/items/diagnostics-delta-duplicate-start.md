# diagnostics-delta-duplicate-start — Report the right instance for duplicated diagnostics

**row:** `diagnostics-delta-duplicate-start` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/core/diagnostics-delta.ts`
- `test/diagnostics-delta.test.ts`

## Acceptance

- [ ] For N-before/M-after duplicates the reported added/removed instances are the ones that actually appeared/disappeared, or start is dropped from delta output

## Evidence

- counts() keeps the first sample per key and pushes it n times. — whole-branch review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.

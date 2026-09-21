# splice-numeric-validation — Validate finite integer spans in applyChanges

**row:** `splice-numeric-validation` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/core/splice.ts`
- `test/splice.test.ts`

## Acceptance

- [ ] Non-integer or non-finite start/length throws a clear error before any splice
- [ ] newText must be a string

## Evidence

- TextChange is a cross-task contract built from compiler output; only negative and out-of-range values are validated today. — whole-branch review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.

# test-build-setup-warning — Stop spawning npm through a shell in test setup

**row:** `test-build-setup-warning` · **pri:** `Low` · **size:** `S`

## Anchors

- `test/setup/global-build.ts`
- `test/matrix/install.mjs`

## Acceptance

- [ ] No DEP0190 warning in a full run; builds and installs still work on Windows

## Evidence

- Every vitest run prints DEP0190. — whole-branch review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.

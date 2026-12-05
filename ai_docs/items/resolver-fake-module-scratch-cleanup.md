# resolver-fake-module-scratch-cleanup — Clean up resolver stub modules

**row:** `resolver-fake-module-scratch-cleanup` · **pri:** `Low` · **size:** `S` · **verified:** `ea7710ebd417484bc45a2e83adf376b979ba2522`

## Anchors

- `test/resolve-typescript.test.ts:150-158`

## Acceptance

- [ ] Give fake TypeScript module fixtures a test-owned lifecycle and remove each on success or failure.
- [ ] Verify the resolver tests pass and leave no process-owned fake module directories after the suite.

## Evidence

- Pre-existing, L0, P2, I5. Each normal resolver test run creates five `faketsc-*` directories in OS temp via `writeFakeModule` and leaves them behind. Repeated runs accumulate scratch.
- The Vitest setup purges fixture-local `.tmp-*` paths, so the normal resolver leaks are distinct from the interrupted-run investigation in `test-scratch-leak-trigger`.
- The fixture lane planner and its independent reviewers examined the calls and observed the residue during Windows scoped/full runs.

# vitest-hook-timeout-flake — Set hookTimeout in vitest.config

**row:** `vitest-hook-timeout-flake` · **pri:** `Medium` · **size:** `S`

## Anchors

- `vitest.config.ts`

## Acceptance

- [ ] `hookTimeout` is set explicitly (at least as generous as `testTimeout`) so a `beforeEach` that spawns a TypeScript worker is not cut off at vitest's 10s default
- [ ] A loaded full-suite run no longer fails with `Hook timed out in 10000ms` on worker-spawning setup hooks

## Evidence

- `vitest.config.ts:6` sets `testTimeout: 30_000` but never sets `hookTimeout`, so hooks keep vitest's 10s default while the tests they set up get 30s — even though the hook does the same worker-spawning work the 30s was raised for. Observed during backlog-remediate run 20260923T032216Z: one full-suite gate failed with exactly three `Error: Hook timed out in 10000ms.` failures in `test/apply-delta.test.ts`, `test/refresh.test.ts` and `test/rename.test.ts` — none of them related to the diff under test — and two immediately-following runs of the identical tree passed on the first attempt, so the failure is load-dependent, not deterministic.

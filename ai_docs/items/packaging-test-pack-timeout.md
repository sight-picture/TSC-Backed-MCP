# packaging-test-pack-timeout — Give the packaging test a pack-sized timeout

**row:** `packaging-test-pack-timeout` · **pri:** `Medium` · **size:** `S`

## Anchors

- `test/packaging.test.ts`
- `vitest.config.ts`

## Acceptance

- [ ] The npm-pack case has an explicit timeout sized for a cold `npm pack --dry-run` on a loaded Windows host (or runs in a separate, non-default lane).
- [ ] Two consecutive full `npm test` runs under load pass the packaging suite.

## Evidence

- Integration gates for PR #102 (attempt 1) and PR #119 (attempt 1) failed only on `test/packaging.test.ts > packaging: npm pack file list > ships only dist/ plus README, LICENSE and package.json` with `Error: Test timed out in 30000ms.`; both passed on re-run. `vitest.config.ts` sets `testTimeout: 30_000`; the suite (`test/packaging.test.ts:59` `describe('packaging: npm pack file list'`) spawns `npm pack`. Landed via #103 in this run.

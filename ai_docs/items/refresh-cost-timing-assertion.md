# refresh-cost-timing-assertion — De-flake the refresh-cost racing-write test

**row:** `refresh-cost-timing-assertion` · **pri:** `Low` · **size:** `S`

## Anchors

- `test/refresh-cost.test.ts`

## Acceptance

- [ ] The racing-write case controls time or mtimes explicitly instead of relying on real elapsed time.
- [ ] It passes 3/3 under a concurrent full-suite load.

## Evidence

- PR #102 gate attempt 1: `FAIL test/refresh-cost.test.ts > refreshProjects re-reads a tsconfig only when its inputs changed > a read racing a write is marked stale, and trusted once its inputs age past the margin` — `AssertionError: expected false to be true`; passed on re-run. Test at `test/refresh-cost.test.ts:131`.

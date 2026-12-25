# mcp-e2e-eof-test-budget — Inner time budgets of the stdin-EOF test exceed its own limit

**row:** `mcp-e2e-eof-test-budget` · **pri:** `Low` · **size:** `S` · **verified:** `969b2ce412d20041359062d3544f6c9b740d36a7`

## Anchors

- `test/mcp-e2e.test.ts`

## Acceptance

- [ ] The request, worker-probe and exit budgets of "pure stdin EOF exits host and workers within five seconds" add up to less than the test's limit, so a slow step fails with its own message.
- [ ] The five-second exit assertion is unchanged.

## Evidence

At 969b2ce: two requests may each take 10 s and the exit wait 5 s, but the test's limit is 20 s. In the failed loaded runs of 2026-12-25 the outer limit fired (`Test timed out in 20000ms`), so the log did not name the slow step.

## Context

Reach L2 (slow host); origin pre-existing; impact P2: a failure loses its diagnosis and may skip the named request error.

# full-validation-timeouts — Diagnose and fix required validation timeouts

**row:** `full-validation-timeouts` · **pri:** `High` · **size:** `M`

## Anchors

- `test/matrix/versions.test.ts`
- `test/lru-eviction.test.ts`
- `test/library-reads.test.ts`
- `test/type-hierarchy.test.ts`
- `vitest.config.ts`

## Acceptance

- [ ] Establish the cause of the observed 30000ms test timeouts with controlled evidence. Correct that cause and verify the unchanged behavioral assertions through the normal full command. Preserve first failures. Do not weaken timeouts, assertions or scope.
- [ ] Explain the differing cases across base and candidate, keep source revisions and raw logs, and verify the fix at its reviewed commit.

## Evidence

- L0, pre-existing suite failure, P1, I4. Full validation fails and blocks qualification. Root cause remains unknown.
- At unchanged 0a6538fad598e474a7ebf25b63085ab5b45512df, just machine-validate exited 1 with 2296 passed, 16 skipped, two failures in TS5.6.3 graph/check_layer_violations partial repair (versions.test.ts:2734, 32311ms) and cycle/coupling caps (versions.test.ts:3361, 30401ms). Duration 1189.38s. Log C:/Users/daryl/.codex/scratch/tsc-01a2b05f/late-base/base-full-recovered.log.
- The prior base full attempt was incomplete after a caller600s deadline. All owned processes were reaped, original log preserved. Recovery changed caller lifetime only.
- Candidate4cb0cd1 full exited1 with2296 passed,16 skipped, three different timeouts (library alias, anonymous ancestor, TS5.6 test references),1025.70s. Scoped candidate82passed1LRUtimeout. Base scoped128passed. These are not same-case failing-base proof for each candidate failure.
- Timestamped host observations showed80–99percentCPU and17–19GiB free memory. Correlation only, no CPU or memory causality claim.

## Context

Current main88b75d6 differs from tested base only in backlog/item docs. Late preview fix remains unqualified. Diagnose in a separate fix lane before further implementations or lands under the remediation red-main rule.

## Notes

Reviewed diagnostic3696cd60bc69567e5626fbe967839dc6489328a1 on executable88b75d6 completed fixedA1/B1/B2/A2, each6passed643skipped,5.73/14.53/14.42/5.76s. Immutable inputs match. INCONCLUSIVE: no reproduced timeout, unknown dispatch/childCPU/external work, overlap below5s. Independent report review PASS only for evidence, historicalI4 and acceptance remain unmet. Source unchanged, all observed owned identities gone. Report .worktrees/fix-full-validation-timeouts.report.md. No scheduling or source fix selected.

Operator approved Directive7/I4 and red-main exception for PR289 at b57b815bbf123e8350215f41610b42a9b2d2a5e8 only. HostedCI qualification used; PR289 merged e898b724a3e823db213a5fb568bf5c166fcfdd5a. This row remains OPEN with unresolved cause and preserved failures. Lane may resume, subsequent commits retain normal checks. Four-arm diagnostic and report-only review did not establish a correction.

Operator instructed the lane to resume after the PR289-only exception and keep this row open. The fixed four-arm diagnostic and its independent report review were inconclusive; no causal correction was verified. Exclude this row from further implementation selection in this bounded lane run. Subsequent heads retain normal checks. PR291 passed its local affected suites and hosted CI without an exception.

2027-01-01 review at 8d3121e. Rechecked .worktrees/fix-full-validation-timeouts.report.md. Four-arm trial did not reproduce the timeout. Later green CI including PR309 cannot establish historical causality. Preserve limits and original evidence.

2027-01-02 PR #319. Full on clean add7289 passed 2486/16 skipped. First membership candidate timed out at runtime:594, library-reads:196 and versions:549. This does not establish a historical cause. Original failures retained.

PR #319 removed measured duplicate reads below capacity. Isolating ambient types in the new fixture preserved all assertions. Final local full passed 2495/16 skipped and Windows CI 2523/16 skipped. Logs under C:/Users/daryl/.codex/scratch/tsc-01a2d229/memberimpl.

# full-validation-timeouts — Diagnose and fix required validation timeouts

**row:** `full-validation-timeouts` · **pri:** `High` · **size:** `M` · **verified:** `88b75d62139bd390df9da5c97a7c35113e5705cc`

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

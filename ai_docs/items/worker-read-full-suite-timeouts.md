# worker-read-full-suite-timeouts — Repair worker read timeouts

**row:** `worker-read-full-suite-timeouts` · **pri:** `High` · **size:** `M` · **verified:** `04428010f78fa68d3c001c41fc395c9b56ef1d71`

## Anchors

- `src/compiler/project.ts`
- `src/worker/handlers/hierarchy.ts`
- `src/worker/handlers/edits.ts`
- `src/worker/context.ts`
- `test/library-reads.test.ts`
- `test/rename-summary.test.ts`
- `test/tools-navigation.test.ts`

## Acceptance

- [ ] Establish the cause of the base-proven library hierarchy timeout and the original unresolved rename/navigation timeouts. Cold-classify the row; split independent mechanisms with tracked dependencies before implementation if needed.
- [ ] Fix the demonstrated cause and every same-mechanism caller without changing deadlines, skipping assertions, suppressing failures or retrying raw gates until green. Preserve physical-alias/containment, rename snapshot and hierarchy contracts.
- [ ] Retain old failing evidence; verify the existing three tests and full merged-main gate after correction. Any diagnostic scope run is not a substitute for the final full gate.

## Evidence

- L0 / P1 / I4. Origin unknown across this remediation run; library hierarchy failure is proven pre-existing relative to the CI edits, not proven pre-existing to the entire run.
- CI branch at base d7b3375 plus macOS/events edits: npm test exit1; library-reads:75 hierarchy test, rename-summary:61 preview-summary test and tools-navigation:108 hierarchy test each exceed30000ms;1468passed/3failed/13skipped,114.42s. Original log: C:/Users/daryl/.codex/scratch/tsc-rem-20261216/ci-matrix-events/full.log.
- Exactly one clean unchanged-base npm test at d7b3375, tree33ed44067fbafa11fc88e0c6ed955c0b2443b0da (same as81f1e6b): exit1, library hierarchy timeout30599ms,1469passed/1failed/13skipped,112.88s. Other two original timeouts did not reproduce; their origin and cause remain unknown. Base log/report: C:/Users/daryl/.codex/scratch/tsc-rem-20261216/ci-base-witness/full.log and C:/Users/daryl/.codex/worktrees/tsc-rem-20261216/ci-base-witness.report.md.
- Current main04428010 has identical src/ and three implicated test files to the reproduced base; only hook/test/docs changes differ. The prior cf60c27 full-main success does not override current red evidence.
- Trigger -> harm: ordinary worker read/rename requests exceed the full-suite budget and block shipping validation. No flake, host-load, environment or shared-root-cause claim is established.
- Investigation anchors: hierarchy declarationKey and renameSource invoke physicalProgramSources; hierarchy traverses Program declarations, rename canonicalizes locations and snapshots. physicalProgramSources realpaths Program sources on each invocation. These are verified call paths and a cost candidate only; profiling must establish attribution before treating an optimization as the fix.
- Preliminary M diagnostic shape; no weakened intermediate or deferral is approved. Other lane publication is held during repair; fix is a prerequisite of the active CI rows.

## Notes

2026-12-16 scoped diagnostic profile: hierarchy workers issued94312 native realpath calls totaling7204.82ms; renamePreview workers48878 calls totaling3900.17ms. First stacks confirm physicalProgramSources->declarationKey/walkSupers and physicalProgramSources->renameSource/buildRenamePreview. Scoped31/31 pass17.54s does not clear the original full red or prove sufficiency/precise await; causal attribution remains open. Profile report: C:/Users/daryl/.codex/worktrees/tsc-rem-20261216/ci-timeout-profile.report.md.

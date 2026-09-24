# Plan review: 20260924T201124Z_backlog-remediate (cycle 0)

| Field | Value |
|---|---|
| Reviewer | cold plan-reviewer-adversarial (retry after stanza-size error) |
| Outcome | passed-with-warnings |
| Findings | block 0 · warn 15 · info 17 (info degree/C2 rows condensed) |
| Anchor verification | performed (first 3 initiatives at HEAD 243a118) |

## Findings and orchestrator resolution

| Initiative | Sev | Rule | Evidence | Resolution |
|---|---|---|---|---|
| (plan) | warn | C2-graph-disagreement | stored conflictGraph empty vs 19 rebuilt edges | regenerated with `bsweep-state.mjs generations --persist` after review |
| symbol-info-followups | warn | C2-wave-conflict | orders 12-13 share symbols.ts | generations serializes shared-file initiatives into different generations |
| rebuild-drops-lastgood-node | warn | C2-wave-conflict | orders 16-17 share context.ts + broken-tsconfig.test.ts | generations serializes shared-file initiatives into different generations |
| broken-intermediate-descendants-unnamed | warn | C2-wave-conflict | orders 17-18 share project.ts + broken-tsconfig.test.ts | generations serializes shared-file initiatives into different generations |
| repair-cycle-fails-fanouts | warn | C2-wave-conflict | orders 18-19 share broken-tsconfig.test.ts | generations serializes shared-file initiatives into different generations |
| cap-upper-bound | warn | 3 | raising TOOLS_LIST_BYTES_CEILING needs operator sign-off (AGENTS.md:109, read-surface.test.ts:18-19); none recorded | initiative deferred pending operator decision; not executed this run |
| publish-plugin-packaging | warn | 3 | package.json->npx hop of the defect-forced chain does not hold (package unpublished, npm view 404); plugin cannot start until publish-release-tooling lands | accepted (advisory) |
| writer-results-agent-shape | warn | 3b | tool-surface-only misapplied to a BREAKING result-shape change across 3 tool files | Scope relabelled: one result-shape change across four writer tools, explicitly not tool-surface-only; TS2353 gate output must be recorded in the PR |
| writer-results-agent-shape | warn | 4 | two regression shapes (relative files/external; diagnostic line/character) | accepted (advisory) |
| get-syntax-tree-followups | warn | 4 | four behaviours under one Acceptance bullet | accepted (advisory) |
| symbol-info-followups | warn | 4 | three shapes across 3 test files | accepted (advisory) |
| callers-callees-followups | warn | 4 | two shapes (callees scan skip; module-level src) | accepted (advisory) |
| enclosing-symbol-followups | warn | 4 | two shapes (anchor correctness; bounded tokenization) | accepted (advisory) |
| find-implementations-non-identifier-names | warn | 3 | edits shared test/fixtures/oop, absent from testFiles | Scope now requires a per-test mkdtemp workspace and forbids editing test/fixtures/oop (same fix applied to callers-callees-followups and document-symbols-source-order) |
| noowner-broken-at-build | warn | 5b | NoOwnerError constructor change with no fanout probe | probe recorded in Risks (3 construct sites, optional param, no ripple; diagnostics.ts:181 path out of scope); fanoutEstimate 2 |
| writer-results-agent-shape | info | 3 | gate-forced types.ts+diagnostics.ts pair holds (diagnostics.ts:17 TS2353) | — |
| runtime-read-dead-code | info | 4 | gate-forced claim holds (typecheck includes test/**; 33 sites / 6 files) | — |
| worker-max-old-space-size | info | anchor | minor line drift in AGENTS.md:95 / context.ts:45 | — |
| (plan) | info | stale-row | all 21 rows present; plan.md header counts the split parent | — |

## Out-of-scope (Directive #3)

- `AGENTS.md:109` states `TOOLS_LIST_BYTES_CEILING` is 23800; live value `test/structural/read-surface.test.ts:24` is 21548. Filed as a spin-off at closeout.

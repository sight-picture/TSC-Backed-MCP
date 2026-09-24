# Plan review — 20260924T034007Z_backlog-remediate (cycle 0)

- Reviewer: cold `plan-reviewer-adversarial`
- Stanza layout: legacy-inline
- Outcome: **passed-with-warnings** — block 0 · warn 9 · info 8
- Anchor verification: performed (initiatives 1–3 in full; 4–15 anchors resolve)

## Findings

| Initiative | Severity | Rule | Evidence | Resolution (orchestrator, pre-stamp) |
|---|---|---|---|---|
| (plan) | warn | C2-graph-disagreement | stored `conflictGraph.edges` empty; rebuilt 4–13, 6–11, 7–14, 8–9, 8–11, 10–15 | `generations --persist` |
| request-scoped-program-sync | warn | C2-wave-conflict | orders 8, 9 both edit `src/compiler/project.ts` | separate generations; per-PR integration gate |
| rename-preview-diff-absolute-paths | warn | 3 | `AGENTS.md:101` omitted; `edits.ts` fallback unrecorded | AGENTS.md in Scope; fallback dropped |
| workspace-load-path-validation | warn | 3 | `src/tools/workspace.ts:8-9` companion unlisted | added to productionFiles |
| preview-diff-limit-units | warn | 5b | `diffBytes` rename probe deferred | probe recorded (ripple 1) |
| vitest-hook-timeout-flake | warn | 5 | 8000 below band | 15000 |
| package-engines | warn | 5 | 12000 below band | 20000 |
| preview-diff-limit-units | warn | 5 | 18000 below band | 28000 |
| runtime-duplication-cleanup | warn | 5 | 15000 below band | 30000 |
| library-file-queries-noowner | info | 3 | 8 files, `defect-forced-companion` re-walked live and holds | — |
| fanout-refresh-cost | info | C2 / 3 | degree 2; `AGENTS.md:103` goes stale; link-following walk gap | AGENTS.md + symlink requirement added |
| library-file-queries-noowner | info | C2 | degree 2 | — |
| evicted-editid-message | info | 3 | `src/core/error-codes.ts` is the worker IPC map | Approach re-pointed |
| program-reuse-mtime-redirects | info | deps | contradictory land-first claim vs #9 | corrected |
| rename-preview-unreadable-masking | info | C2 / anchor | claimed `edits.ts` overlap with #7; row anchor `handlers.ts:258` stale (now `handlers/edits.ts:57`) | #7 no longer touches `edits.ts` |

## Non-rubric observations

- Stanzas 5, 8, 9, 11 exceed 5120 B (harmless inline).
- #6: use a `pathKey` prefix test, not `assertWithinRoot`, per hit (applied).
- #2: required-check marking is a branch-protection change — operator step.
- Addenda `hotspot_files` cites `edit-store.ts` at 261 LOC; now 354.

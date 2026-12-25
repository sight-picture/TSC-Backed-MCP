# S4 — file operations and caller edits plan
<!-- purpose: Plan catalog slice S4; distinguish proposed work from inspected shipped scope. -->
<!-- scope: in-repo -->
<!-- artifact: plan -->
<!-- status: active -->

## Authority and execution boundary

| Field | Contract |
|---|---|
| Baseline | d9e7dec7e7c926fb67bbf750bda553ae353f7ce1; inspected 2026-12-16. Re-derive source before implementation |
| Authority | [Parent design](../design/2026-09-21-tsc-mcp-design.md), amended by [S1](../design/2026-09-23-s1-read-surface-design.md); this plan proposes work and approves no public contract |
| Requirements | R1 plan the catalog slice; R2 ground proposed work in current source; R3 route work through stable backlog IDs |
| Non-goals | Implement tools now; change schemas/ratchets; approve dependencies, trust boundaries or persisted formats; recreate shipped LRU |
| Assumptions | Source establishes shipped presence; test files establish coverage intent, not current passing status |
| Envelope | Agents use multiple workspaces and overlapping interruptible requests; each worker uses its workspace compiler. Do not narrow existing concurrency guarantees |
| Prerequisites | Record operator decisions for public APIs, tools/list growth, new dependencies and persisted undo before dependent implementation; cold-plan each mechanism |
| Budget | This planning change: documentation and backlog tracking only (31 files, over the 10-file check-in; landed on the operator instruction of 2026-12-25 to land this branch); zero production files/public interfaces. Future L rows need measured file lists and operator D6 check-in before over-budget work |
| Optional work | None |

Linked future rows are filed in the [backlog](../backlog.md); the operator approved publishing these plans and rows on 2026-12-25. Source citations were re-checked against 2e6d392. Publishing these plans does not approve them or any proposed API.

## Status and proposed scope

Active records open proposed mechanisms and unresolved operator contracts; none of these tools is registered at the inspected baseline.


Required R1: cover move_file pair and caller text_edit/multi_file_edit pairs (6 proposed descriptors), plus operation-capable lifecycle internals. Caller edits share existing splice/hash/undo safeguards and remain exempt only from LS origin, as parent design:240–248 states.

Required R1/R2: plan operation-aware EditPreview/UndoRecord/EditStore/FileWriter and reverse operation order; existence/absence plus content preconditions for source/destination, affected-path closure, directory/junction/case handling, case-only rename, refusal of collision/path escape, rollback after each operation failure, undo drift, changed-file invalidation and post-move diagnostic ownership. Derive actual persisted undo handling before selecting its migration policy; this is an operator gate, not approval to alter persisted data.

Enabling R1: sequence an independently complete operation primitive/transaction/undo slice, then move_file importer edits, then caller edit descriptors; caller text edits can be designed independently but must not partially migrate shared stores. A split must leave every landed seam complete, and any implementation remainder must have deps rows before its first merge.

Verification proposals: rename/create/delete inverses where emitted; failure injected at every mutation boundary; absent destination becoming present between preview/apply; source drift; existing target; move across configs; importer updates; case-sensitive and case-folded platforms; junction containment; reload/undo after restart; exact tree hashes after rollback. No file operation or migration is executed in this docs PR.


## Tracked work and ordering

| Row | Dependencies | Proposed deliverable |
|---|---|---|
| [catalog-s4-contract-decision](../items/catalog-s4-contract-decision.md) | None; operator decision required | BLOCKED: operator file-operation contracts and persisted undo migration — record API, absence/existence preconditions and migration choice |
| [catalog-s4-operation-transaction](../items/catalog-s4-operation-transaction.md) | catalog-s4-contract-decision | Operation-aware preview/store/undo/FileWriter transaction and chosen persistence migration; failure at each operation boundary restores exact tree and restart undo honors drift. core/types.ts:13–22; host/edit-store.ts; host/file-writer.ts; host/undo-store.ts |
| [catalog-s4-move-file](../items/catalog-s4-move-file.md) | catalog-s4-operation-transaction | move_file pair combines importer edits and physical move with rollback/revert; cross-project importers resolve and collision/case/path policies hold. Parent:200 |
| [catalog-s4-caller-edits](../items/catalog-s4-caller-edits.md) | catalog-s4-operation-transaction | text_edit/multi_file_edit pairs share caller splice escape hatch; exact multi-file edits or clean refusal with overlap/drift/encoding/path guards. Parent:242–246; core/splice.ts |

## Validation commands (future execution)

Run from checkout root. First verify node_modules/vitest/vitest.mjs exists; if absent, satisfy [runtime](../runtime.md) installation prerequisites. Do not invoke extensionless npm/npx directly through the machine gate.

- just machine-validate typecheck
- just machine-validate test
- just machine-validate (full ci recipe)
- node C:/Users/daryl/.claude/scripts/validation-gate.mjs -- node node_modules/vitest/vitest.mjs run test/structural test/registration.test.ts

Use existing tests/fixtures before adding new ones; require observed failing baseline and passing corrected behavior for new implementation regressions. Matrix checks use 5.6.3, 5.9.3 and 6.0.3. Preserve first failures; no retry-to-green. These commands have not been run for this documentation change.

## Decisions, prerequisites and questions

| Decision | Reason / rejected alternative |
|---|---|
| Reuse existing compiler/runtime seams | Fewest parts; do not create a second disk writer or copy hash/diff logic |
| Separate mechanisms through dependency rows | Each future PR must be complete; no half-migrated store or silently dropped output |
| Preserve operator gates | This documentation does not authorize schema, budget, dependency or persistence changes |
| Verify behavior at lowest useful level | Named fixture oracles catch wrong results; snapshots alone do not prove semantics |

Open questions are recorded in the linked operator-decision row. Resolve its semantics before code; record answers and leave unresolved work blocked. Every row needs a cold implementation plan with exact files and checks.

## Closeout

Verify all linked IDs/dependencies against the live backlog; update only delivered rows and record exact head/test evidence. A docs-only plan PR needs link/marker checks and its required CI gate; no product test claim is implied.

- [ ] backlog: sync ai_docs/backlog.md

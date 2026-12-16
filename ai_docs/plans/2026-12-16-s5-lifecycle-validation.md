# S5 — lifecycle evidence and writer validation plan
<!-- purpose: Plan catalog slice S5; distinguish proposed work from inspected shipped scope. -->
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
| Budget | This planning change: six Markdown files, zero production files/public interfaces. Future L rows need measured file lists and operator D6 check-in before over-budget work |
| Optional work | None |

Publication is blocked until all linked future rows exist through backlog.mjs and the operator approves the complete documentation/bookkeeping budget. Item links in a local draft may be unresolved; draft-payload verification is not live-link proof. Approval of these plans does not approve proposed APIs.

## Status and proposed scope

Active records live per-writer validation obligations; existing LRU and rename roundtrip are shipped-in-source, tests-present, unverified this session.


Required R1/R2: evidence ledger of already implemented LRU, pins and rename layer-5 roundtrip using anchors above; mark shipped-in-source and tests-present, not verified-passing-today. Link both existing historical plans. No replacement LRU work is proposed.

Required R1: distinguish original S5 objective (already implemented) from parent testing ambition (every future mutator in disposable worktrees). Future S3/S4 writers carry their own layer-5 additions; S5 plan supplies validation checklist only. Do not claim rename proves file-operation rollback or every future tool.

Enabling R1/R2: execution checklist uses actual current smoke config and opt-in, isolated state directory, primary baseline status/HEAD/worktrees, dependency graft, no affected graft paths, apply/revert hash restoration and teardown target survival. Local only, alone; never turn on in CI or parallel gates. If configured real repo or dependencies are unavailable, record the concrete missing prerequisite, not a pass or silent skip.

Existing LRU verification commands are proposed future commands through machine validation:
- node C:/Users/daryl/.claude/scripts/validation-gate.mjs -- node node_modules/vitest/vitest.mjs run test/lru-eviction.test.ts test/project.test.ts test/runtime.test.ts test/request-scoped-sync.test.ts test/rename.test.ts
- TSC_MCP_SMOKE_APPLY=1 with node C:/Users/daryl/.claude/scripts/validation-gate.mjs -- npx vitest run --config vitest.smoke.config.ts test/smoke/worktree-apply.test.ts (set env via script-bridge; run alone).
- Future changed production slices run current typecheck/full suite cadence as required; these commands do not imply a run happened.


## Tracked work and ordering

| Row | Dependencies | Proposed deliverable |
|---|---|---|
| [catalog-s3-import-cleanup](../items/catalog-s3-import-cleanup.md) | catalog-s3-preview-builder | organize_imports/remove_unused_imports pairs use compiler import-organization modes; expected imports changed without unrelated formatting, stale apply refuses. Actual modes must be proved across matrix |
| [catalog-s3-diagnostic-fixes](../items/catalog-s3-diagnostic-fixes.md) | catalog-s3-preview-builder | code_fix/fix_all pairs share diagnostic-fix discovery/selection; diagnostic_details identity selects exact expected correction and stale/unsupported actions refuse |
| [catalog-s3-add-import](../items/catalog-s3-add-import.md) | catalog-s3-diagnostic-fixes | add_import pair selects the decided import candidate through verified compiler fixes; imports the intended module/symbol and refuses ambiguous or unavailable candidate. Public candidate identity must be decided before implementation |
| [catalog-s3-refactor-edits](../items/catalog-s3-refactor-edits.md) | catalog-s3-preview-builder | refactor/extract_method/extract_variable pairs share TS refactor mechanism; discover and select expected refactor, extraction preserves code around edited spans |
| [catalog-s3-format-edits](../items/catalog-s3-format-edits.md) | catalog-s3-preview-builder | format_document/format_range pairs share formatting edit mechanism; range edits preserve outside range and exact formatting preferences are honored |
| [catalog-s4-move-file](../items/catalog-s4-move-file.md) | catalog-s4-operation-transaction | move_file pair combines importer edits and physical move with rollback/revert; cross-project importers resolve and collision/case/path policies hold. Parent:200 |
| [catalog-s4-caller-edits](../items/catalog-s4-caller-edits.md) | catalog-s4-operation-transaction | text_edit/multi_file_edit pairs share caller splice escape hatch; exact multi-file edits or clean refusal with overlap/drift/encoding/path guards. Parent:242–246; core/splice.ts |

## Validation commands (future execution)

Run from checkout root. First verify node_modules/vitest/vitest.mjs exists; if absent, satisfy [runtime](../runtime.md) installation prerequisites. Do not invoke extensionless npm/npx directly through the machine gate.

- just machine-validate typecheck
- just machine-validate test
- just machine-validate (full ci recipe)
- node C:/Users/daryl/.claude/scripts/validation-gate.mjs -- node node_modules/vitest/vitest.mjs run test/structural test/registration.test.ts

Use existing tests/fixtures before adding new ones; require observed failing baseline and passing corrected behavior for new implementation regressions. Matrix checks use 5.6.3, 5.9.3 and 6.0.3. Preserve first failures; no retry-to-green. These commands have not been run for this documentation change.

## Shipped evidence (presence, not a current passing result)

| Mechanism | Source / existing tests |
|---|---|
| LRU and pinning | src/compiler/project.ts:116–136; src/worker/context.ts:71–100; src/worker/handlers.ts:57–62,141; src/worker/handlers/edits.ts:64–66; src/host/runtime.ts:267,276,285,326–330 |
| LRU coverage | test/lru-eviction.test.ts:59–143: rebuild, pins, retain filtering, overlapping request, under-cap and config cases |
| Rename layer 5 | test/smoke/worktree-apply.test.ts:23–33,60,163–226: opt-in TradeWise preview/apply/revert, graft write guard, exact changed files, hash restoration and primary/dependency survival |

Historical original plans: [LRU](20260924T150322Z_backlog-remediate/plan/lru-eviction-materialized-projects.md), [rename worktree](20260924T150322Z_backlog-remediate/plan/layer5-worktree-apply-roundtrip.md). Their paths and commands are historical; current source and runtime docs govern. No new LRU row is proposed.

Run the focused LRU command only after CLI preflight:

node C:/Users/daryl/.claude/scripts/validation-gate.mjs -- node node_modules/vitest/vitest.mjs run test/lru-eviction.test.ts test/project.test.ts test/runtime.test.ts test/request-scoped-sync.test.ts test/rename.test.ts

Run opt-in smoke alone via script-bridge env {TSC_MCP_SMOKE_APPLY: "1"}, cwd checkout root:

node C:/Users/daryl/.claude/scripts/validation-gate.mjs -- node node_modules/vitest/vitest.mjs run --config vitest.smoke.config.ts test/smoke/worktree-apply.test.ts

Never enable this in CI or parallel gates. Missing target/dependency prerequisites must be reported concretely; a skip is not a pass. Every future writer row above owns its layer-5 acceptance before shipping. Do not defer writer coverage into an untracked generic S5 remainder.

## Decisions, prerequisites and questions

| Decision | Reason / rejected alternative |
|---|---|
| Reuse existing compiler/runtime seams | Fewest parts; do not create a second disk writer or copy hash/diff logic |
| Separate mechanisms through dependency rows | Each future PR must be complete; no half-migrated store or silently dropped output |
| Preserve operator gates | This documentation does not authorize schema, budget, dependency or persistence changes |
| Verify behavior at lowest useful level | Named fixture oracles catch wrong results; snapshots alone do not prove semantics |

Open questions: target availability for future smoke; writer-specific fixture selection; no current passing-test evidence. Existing rename coverage does not prove future file-operation rollback.

## Closeout

Verify all linked IDs/dependencies against the live backlog; update only delivered rows and record exact head/test evidence. A docs-only plan PR needs link/marker checks and its required CI gate; no product test claim is implied.

- [ ] backlog: sync ai_docs/backlog.md

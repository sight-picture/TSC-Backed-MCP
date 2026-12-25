# S3 — LanguageService edit plan
<!-- purpose: Plan catalog slice S3; distinguish proposed work from inspected shipped scope. -->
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


Required R1: enumerate ten operation pairs (20 proposed descriptors): organize_imports, code_fix, fix_all, refactor, extract_method, extract_variable, add_import, remove_unused_imports, format_document, format_range. Existing rename pair is shipped and reused, not counted as new. Generic refactor and extraction conveniences share the compiler mechanism.

Enabling R1/R2: identify compiler/edits.ts:123–145 as existing hashing/diff/preview logic to extract and reuse after cold design review. Extend actual TsApi/ts-types compatibility checks only when future implementation selects and verifies LanguageService APIs across supported versions. Marshal FileTextChanges through existing Runtime/EditStore/apply/revert and LRU pins; preserve exact replay and snapshot text. No AST printer rewrite, optional compatibility shim or alternate disk writer.

Required R1: code_fix consumes diagnostic_details' reported diagnostic/fix identity; distinguish fix-all identity from single fix and generic refactor action discovery from execution. Enumerate precise future operator/schema questions for range addressing, formatting preferences, action selectors, and tools/list growth. If a compiler action creates files or emits commands, the text-only S3 subset must refuse unsupported output; the complete action belongs behind S4's operation support, never silently discard it. This dependency is disclosed as proposed slice partition, not an accepted runtime limitation.

Verification proposals: operation-specific expected edits and no-op/refusal cases; multi-project compiler differences; duplicate/conflicting spans; CRLF/BOM; stale previews; rollback; read-only; pin lifetime and diagnostics ownership. Reuse existing regression fixtures before adding tests. All proposed writers get layer-5 coverage after their implementation, not an assertion that today's rename fixture covers them.


## Tracked work and ordering

| Row | Dependencies | Proposed deliverable |
|---|---|---|
| [catalog-s3-contract-decision](../items/catalog-s3-contract-decision.md) | None; operator decision required | BLOCKED: operator edit schemas and tools/list budget — record selectors, range/format inputs and action support |
| [catalog-s3-preview-builder](../items/catalog-s3-preview-builder.md) | catalog-s3-contract-decision | Shared FileTextChanges preview construction extracted from compiler/edits.ts:123–145; rename behavior unchanged and second LS edit uses exact snapshot/hash/diff/diagnostics/pin path |
| [catalog-s3-import-cleanup](../items/catalog-s3-import-cleanup.md) | catalog-s3-preview-builder | organize_imports/remove_unused_imports pairs use compiler import-organization modes; expected imports changed without unrelated formatting, stale apply refuses. Actual modes must be proved across matrix |
| [catalog-s3-diagnostic-fixes](../items/catalog-s3-diagnostic-fixes.md) | catalog-s3-preview-builder | code_fix/fix_all pairs share diagnostic-fix discovery/selection; diagnostic_details identity selects exact expected correction and stale/unsupported actions refuse |
| [catalog-s3-add-import](../items/catalog-s3-add-import.md) | catalog-s3-diagnostic-fixes | add_import pair selects the decided import candidate through verified compiler fixes; imports the intended module/symbol and refuses ambiguous or unavailable candidate. Public candidate identity must be decided before implementation |
| [catalog-s3-refactor-edits](../items/catalog-s3-refactor-edits.md) | catalog-s3-preview-builder | refactor/extract_method/extract_variable pairs share TS refactor mechanism; discover and select expected refactor, extraction preserves code around edited spans |
| [catalog-s3-format-edits](../items/catalog-s3-format-edits.md) | catalog-s3-preview-builder | format_document/format_range pairs share formatting edit mechanism; range edits preserve outside range and exact formatting preferences are honored |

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

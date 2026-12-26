# S4 — file operations and caller edits plan
<!-- purpose: Plan catalog slice S4; distinguish proposed work from inspected shipped scope. -->
<!-- scope: in-repo -->
<!-- artifact: plan -->
<!-- status: active -->

## Authority and execution boundary

| Field | Contract |
|---|---|
| Baseline | d9e7dec7e7c926fb67bbf750bda553ae353f7ce1; inspected 2026-12-16. Re-derive source before implementation |
| Authority | [Parent design](../design/2026-09-21-tsc-mcp-design.md), amended by [S1](../design/2026-09-23-s1-read-surface-design.md); approved contracts below govern implementation |
| Requirements | R1 plan the catalog slice; R2 ground proposed work in current source; R3 route work through stable backlog IDs |
| Non-goals | Implement tools or migrate persisted data in this decision record |
| Assumptions | Source establishes shipped presence; test files establish coverage intent, not current passing status |
| Envelope | Agents use multiple workspaces and overlapping interruptible requests; each worker uses its workspace compiler. Do not narrow existing concurrency guarantees |
| Prerequisites | Cold-plan each mechanism. Check the file budget before implementation |
| Budget | Operator requested the complete 24-row approval update. Check the actual implementation file count per change set |
| Optional work | None |

## Approved contracts

Operator approved S2–S4 on 2026-12-26. These decisions supersede the proposal and resolve the contract-decision row for this slice.

Use the [shared decisions](2026-12-16-s2-analysis-catalog.md#shared-decisions) and [S3 preview and range contracts](2026-12-16-s3-language-service-edits.md).

| Area | Contract |
|---|---|
| move_file | from and to for one owned file. Require an existing in-root parent and a valid destination owner. Allow cross-config moves. Update importers across every seeing project. Deduplicate identical edits. Refuse conflicts and incomplete coverage. |
| Collisions | Require destination absence at preview and apply. Use a no-replacement filesystem operation at mutation time. Support case-only moves through a unique intermediate path on case-insensitive filesystems. Reject escapes, symlink and junction traversal, and ambiguous aliases. |
| text_edit, multi_file_edit | One {file, changes} or {files} array of those entries. Each change has range and newText. Use the original snapshot. Empty range inserts, empty replacement deletes. Preserve same-position insertion order. Reject overlaps and duplicate physical file entries. |
| Transaction | Stage all affected paths including both move endpoints. Guard presence, content and encoding or expected absence. Use FileWriter for all writes. Reverse completed steps on failure. Report failed restoration by path. Support create, rename and delete inverses internally. |
| Verification | Default to affected files. Offer verifyScope project across affected owning projects. Refresh ownership after moves and map old to new path when comparing diagnostics. Preserve apply_with_verify behavior when the delta is unavailable. Warn that the edit remains applied. |
| Undo | Validate legacy {records, seq} as v1. Use a distinct versioned v2 envelope with before/after presence, content, encoding and inverse operations. Preserve sequence numbers, ordering and retention limits. Migrate atomically on first successful state write. Refuse malformed or unknown versions without overwriting history. |
| Compatibility | Ship an ADR and CHANGELOG migration note with implementation. Document unwinding operation records before downgrade. The legacy reader accepts any records array and numeric seq, so v2 must avoid that shape. |

## Implementation and verification

Verification proposals: rename/create/delete inverses where emitted; failure injected at every mutation boundary; absent destination becoming present between preview/apply; source drift; existing target; move across configs; importer updates; case-sensitive and case-folded platforms; junction containment; reload/undo after restart; exact tree hashes after rollback.


## Tracked work and ordering

| Row | Dependencies | Deliverable |
|---|---|---|
| [catalog-s4-operation-transaction](../items/catalog-s4-operation-transaction.md) | None | Operation-aware preview/store/undo/FileWriter transaction and chosen persistence migration; failure at each operation boundary restores exact tree and restart undo honors drift. core/types.ts:13–22; host/edit-store.ts; host/file-writer.ts; host/undo-store.ts |
| [catalog-s4-move-file](../items/catalog-s4-move-file.md) | catalog-s4-operation-transaction | move_file pair combines importer edits and physical move with rollback/revert; cross-project importers resolve and collision/case/path policies hold. Parent:200 |
| [catalog-s4-caller-edits](../items/catalog-s4-caller-edits.md) | catalog-s4-operation-transaction | text_edit/multi_file_edit pairs share caller splice escape hatch; exact multi-file edits or clean refusal with overlap/drift/encoding/path guards. Parent:242–246; core/splice.ts |

## Validation commands (future execution)

Run from checkout root. First verify node_modules/vitest/vitest.mjs exists; if absent, satisfy [runtime](../runtime.md) installation prerequisites. Do not invoke extensionless npm/npx directly through the machine gate.

- just machine-validate typecheck
- just machine-validate test
- just machine-validate (full ci recipe)
- node C:/Users/daryl/.claude/scripts/validation-gate.mjs -- node node_modules/vitest/vitest.mjs run test/structural test/registration.test.ts

Use existing tests/fixtures before adding new ones; require observed failing baseline and passing corrected behavior for new implementation regressions. Matrix checks use 5.6.3, 5.9.3 and 6.0.3. Preserve first failures; no retry-to-green. Run the relevant checks for each implementation.

## Decisions, prerequisites and questions

| Decision | Reason / rejected alternative |
|---|---|
| Reuse existing compiler/runtime seams | Fewest parts; do not create a second disk writer or copy hash/diff logic |
| Separate mechanisms through dependency rows | Each future PR must be complete; no half-migrated store or silently dropped output |
| Verify behavior at lowest useful level | Named fixture oracles catch wrong results; snapshots alone do not prove semantics |

Each row needs a cold implementation plan with exact files and checks. Escalate any change to the approved contracts.

## Closeout

Verify all linked IDs/dependencies against the live backlog; update only delivered rows and record exact head/test evidence. A docs-only plan PR needs link/marker checks and its required CI gate; no product test claim is implied.

- [ ] backlog: sync ai_docs/backlog.md

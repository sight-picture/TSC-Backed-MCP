# S3 — LanguageService edit plan
<!-- purpose: Plan catalog slice S3; distinguish proposed work from inspected shipped scope. -->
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

Use the [shared decisions](2026-12-16-s2-analysis-catalog.md#shared-decisions) and existing rename summary, exact replay, hash, diagnostic, pin, undo and read-only paths. Preview may omit workspaceId only for one loaded workspace. Apply requires workspaceId and editId. Bind new IDs to workspace and operation. Reject a mismatched apply before consumption and prove the correct apply still works. Keep rename IDs exclusive to rename_apply and apply_with_verify. Generalize apply_with_verify to every operation. Discovery, ambiguity and no-op responses stage nothing.

Use [S1](../design/2026-09-23-s1-read-surface-design.md) token positions or a range with 1-based start and exclusive end {line, character} in UTF-16 units excluding BOM. Reject split surrogate pairs and CRLF. Revalidate action selection on the current snapshot.

| Pair | Contract |
|---|---|
| organize_imports, remove_unused_imports | One owned file. Compiler modes All and RemoveUnused respectively. |
| code_fix | Select file, line, character, code and optional exact text. Select fixName and opaque actionId from diagnostic_details or preview discovery. Add actionId to diagnostic_details. List candidates when selector omitted. |
| fix_all | Require a selected fix with compiler fixId. Use getCombinedCodeFix for one file. Refuse missing or ambiguous identity. |
| add_import | Discover unresolved-symbol candidates with module specifier, imported name, import form and actionId. Require explicit selection for multiple candidates. |
| refactor | Token position or range. Discover refactor/action pairs and unavailable reasons without a selector. Execute the selected pair only. |
| extract_method, extract_variable | Nonempty range. Share refactor discovery and execution. Expose scopes and require selection when multiple apply. Return suggested rename location when supplied. |
| format_document, format_range | Compiler formatting edits. Accept tabSize, indentSize, convertTabsToSpaces and newLineCharacter. Default to four-space indentation and existing newline style. Refuse edits outside a requested range. |

Gate file creation on [S4 transaction support](2026-12-16-s4-file-operations.md). Refuse actions requiring commands or unsupported interactive input. Expose the reason during discovery. Never stage a partial action.

## Implementation and verification

Verification proposals: operation-specific expected edits and no-op/refusal cases; multi-project compiler differences; duplicate/conflicting spans; CRLF/BOM; stale previews; rollback; read-only; pin lifetime and diagnostics ownership. Reuse existing regression fixtures before adding tests. All proposed writers get layer-5 coverage after their implementation, not an assertion that today's rename fixture covers them.


## Tracked work and ordering

| Row | Dependencies | Deliverable |
|---|---|---|
| [catalog-s3-preview-builder](https://github.com/sight-picture/TSC-Backed-MCP/pull/283) | None | Shipped the shared FileTextChanges preview builder and worker pin path. Verified rename and a real TS2552 spelling edit on all three compilers. See [tool surface](../tool-surface.md). |
| [catalog-s3-import-cleanup](https://github.com/sight-picture/TSC-Backed-MCP/pull/293) | None (shipped) | Shipped both preview/apply pairs using fixed All/RemoveUnused compiler modes. Exact compiler edits, drift/refusal, authority and undo verified across 5.6.3/5.9.3/6.0.3; isolated real-repo rename and both cleanup round trips passed (7 cases, zero skips). Hosted full CI and scan passed at f8a79ae. |
| [catalog-s3-diagnostic-fixes](../items/catalog-s3-diagnostic-fixes.md) | None | code_fix selects an exact current action from diagnostic_details or preview discovery. Refuse stale or unsupported actions. |
| [catalog-s3-fix-all](../items/catalog-s3-fix-all.md) | catalog-s3-diagnostic-fixes | fix_all uses the selected compiler fixId for one file. |
| [catalog-s3-add-import](../items/catalog-s3-add-import.md) | catalog-s3-diagnostic-fixes | add_import pair selects the decided import candidate through verified compiler fixes; imports the intended module/symbol and refuses ambiguous or unavailable candidate. Public candidate identity must be decided before implementation |
| [catalog-s3-refactor-edits](../items/catalog-s3-refactor-edits.md) | catalog-s3-preview-builder | refactor/extract_method/extract_variable pairs share TS refactor mechanism; discover and select expected refactor, extraction preserves code around edited spans |
| [catalog-s3-format-edits](../items/catalog-s3-format-edits.md) | catalog-s3-preview-builder | format_document/format_range pairs share formatting edit mechanism; range edits preserve outside range and exact formatting preferences are honored |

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

Operator approved the preview pin prerequisite for import cleanup. The separate fix verified overlapping preview delivery, scoped snapshots and late arrival ordering before import cleanup.

Each row needs a cold implementation plan with exact files and checks. Escalate any change to the approved contracts.

## Closeout

Verify all linked IDs/dependencies against the live backlog; update only delivered rows and record exact head/test evidence. A docs-only plan PR needs link/marker checks and its required CI gate; no product test claim is implied.

- [ ] backlog: sync ai_docs/backlog.md

# Backlog

<!-- purpose: Open work only. Slim-index format — triage in the table, implementation detail in items/<id>.md. Sync rows on ship. -->
<!-- scope: in-repo -->



## Agent contract

| | |
|---|---|
| **Scope** | This file lists unfinished work only. It is not a changelog. |
| **MUST** | Write backlog changes only with `node ~/.claude/scripts/backlog.mjs <subcommand> <repo-root> …` (absolute global path; `--help` lists the current CLI). The writer lint-checks transactionally and keeps slim rows and detail files in lockstep. Git history and per-item `verified` SHAs track recency. If Node or the writer is unavailable, stop and report; non-v15 requires `/doc-audit initial`. |
| **MUST** | Remove or update backlog rows when work ships; do it in the same PR or an immediate follow-up. Closing a row also deletes its `ai_docs/items/<id>.md` — use `/close-backlog-rows` (or `backlog.mjs close`), which does both atomically. |
| **MUST** | End implementation plans with a final todo: `backlog: sync ai_docs/backlog.md`. |
| **MUST** | Use stable, kebab-case `id` values per open row. |
| **MUST** | Keep the `do` cell **slim** — a bold title + one concrete next deliverable + `[type: …]` + `[source: …]` tags (≤~250 chars). Enough to triage, not to implement. |
| **MUST** | Spill implementation detail (`Anchors:`, acceptance criteria, long-form evidence) to `ai_docs/items/<id>.md` for any **code-touching row**, and point the `detail` cell at it. Use `templates/items.md`. Pure-prose rows (Defer rationale, decision notes) may stay inline with `detail: —`. |
| **MUST** | Set `size` per row: `S` (≤1 prod file) / `M` (2–4 prod files) / `L` (>4 prod files or >1 regression shape). `L` is a **split-candidate** — split it into per-slice children before planning against it. >3 test files is also a split-candidate. |
| **MUST** | Keep `deps` to backlog row ids or `—` (`none` ≡ `—`). A dep id matching a live open row = this row is blocked; an id absent from the backlog = satisfied (open-work-only). |
| **MUST NOT** | Add `Completed`, `Shipped`, `Done`, `History`, or `Changelog` sections. Git is the archive. |
| **MUST NOT** | Leave done items in the open table. |
| **MUST NOT** | Inline `Anchors:`/acceptance/multi-line evidence in a code-touching row's `do` cell, or add `### <id>` body sections per item. The slim row + its `items/<id>.md` are the canonical pair. |

## Standing rules

<!-- Ongoing practices, not deletable work items. -->

- **Reprioritize on each audit pass.** Stale priority order is a finding.
- **Keep rows planner-ready.** A row is ready when an agent can read it cold and start a plan: a clear title + next deliverable in the `do` cell, the live anchors in `items/<id>.md`.
- **Replace stale umbrella rows with concrete follow-ons** before planning against them.
- **Detail lives in `items/<id>.md`, evidence in referenced reports** — not in this file. The `do` cell carries the title + next step only; the detail file carries anchors + acceptance + a one-line evidence summary plus the report path.
- **Weak-evidence flag.** When a row's signal is thin (single retro session, self-audit only, etc.) say so explicitly in the `do` cell ("Weaker evidence — N until external session reproduces").
- **Priority tiers:** Critical > High > Medium > Low > Defer.
- See `workflow.md` → **Backlog closure** for close-in-PR expectations.

---

## Critical

<!-- Production-breaking or blocking work. Empty section is fine; keep the header. -->

| id | pri | deps | do | size | detail |
|----|-----|------|----|------|--------|
<!-- | id | Pri | — | **Title** — deliverable [type: …] [source: …] | S | items/<id>.md | -->

## High

| id | pri | deps | do | size | detail |
|----|-----|------|----|------|--------|
| `ts7-workspace-model` | High | ts7-lsp-client | BLOCKED: transport proof and graph/lifecycle approvals pending. **Map workspace_load onto tsc --lsp** — define didOpen, build the project graph and bound ancestor config loading. [type: feature] [source: ts7-lsp-spike-20260924] | M | items/ts7-workspace-model.md |
| `ts7-read-tools` | High | ts7-workspace-model | **Serve the read tools from `tsc --lsp`** — references, implementations (LanguageService-equivalent filters), call hierarchy, workspace symbol, definitions/document symbols, pull diagnostics; TS 7 gaps stated in the result; two-backend parity test. [type: feature] [source: ts7-lsp-spike-20260924] | M | items/ts7-read-tools.md |
| `ts7-rename-pipeline` | High | ts7-workspace-model | **Feed `textDocument/rename` into the preview/apply/undo pipeline** — convert the LSP WorkspaceEdit to the existing `EditPreview` so apply, verify, revert and the diagnostics delta work unchanged on TS 7. [type: feature] [source: ts7-lsp-spike-20260924] | S | items/ts7-rename-pipeline.md |
| `ts7-unstable-gaps` | High | ts7-read-tools, ts7-version-dispatch | **Fill the TS 7 gaps LSP cannot serve** — `type_hierarchy`, `get_syntax_tree`, structured `symbol_info` and the `find_references` write/type-position flags via `typescript/unstable/*`, version-guarded. [type: feature] [source: ts7-lsp-spike-20260924] | L | items/ts7-unstable-gaps.md |
| `ts7-version-dispatch` | High | ts7-read-tools, ts7-rename-pipeline | **Route TypeScript >= 7 workspaces to the LSP backend** — replace the >= 7 refusal with dispatch, return a coded unsupported error for tools with no LSP handler, and prove this repo's own workspace loads. [type: feature] [source: ts7-lsp-spike-20260924] | M | items/ts7-version-dispatch.md |
| `ts7-matrix-tree` | High | ts7-version-dispatch | **Run the version-matrix suites on a TypeScript 7 tree** — add 7.x to the single `VERSIONS` list, give every contract-table row a TS 7 expectation, and move the suites' JS-API calls to backend-neutral checks. [type: test] [source: ts7-lsp-spike-20260924] | L | items/ts7-matrix-tree.md |
| `ts7-lsp-client` | High | — | BLOCKED: native RC graceful shutdown unverified — **Build the TS 7 LSP client** — re-derive pinned lifecycle and ship only with exact-head green proof. [type: feature] [source: ts7-lsp-spike-20260924] | M | items/ts7-lsp-client.md |
<!-- | id | Pri | — | **Title** — deliverable [type: …] [source: …] | S | items/<id>.md | -->

## Medium

| id | pri | deps | do | size | detail |
|----|-----|------|----|------|--------|
| `mcp-cancel-ignored` | Medium | — | **BLOCKED: V3/D6 cancellation contract and scope approval pending.** Propagate explicit cancellation with safe worker cleanup; reviewed plan needs cooperative granularity and 12 files. [type: defect] [source: remediation-plan-review-20261210] | M | items/mcp-cancel-ignored.md |
| `mcp-cancel-falsy-request-id` | Medium | — | **BLOCKED: awaiting upstream SDK backport (typescript-sdk PR 3044), else operator choice.** Cancel falsy request IDs. [type: defect] [source: remediation-20261214] | M | items/mcp-cancel-falsy-request-id.md |
| `catalog-s2-contract-decision` | Medium | — | **BLOCKED: operator decision required** — **s2 contract decision** [type: docs] [source: plan-wider-tool-catalog-20261216] | S | items/catalog-s2-contract-decision.md |
| `catalog-s3-contract-decision` | Medium | — | **BLOCKED: operator decision required** — **s3 contract decision** [type: docs] [source: plan-wider-tool-catalog-20261216] | S | items/catalog-s3-contract-decision.md |
| `catalog-s4-contract-decision` | Medium | — | **BLOCKED: operator decision required** — **s4 contract decision** [type: docs] [source: plan-wider-tool-catalog-20261216] | S | items/catalog-s4-contract-decision.md |
| `catalog-s2-module-graph` | Medium | catalog-s2-contract-decision | **BLOCKED: operator contract approval pending** — **s2 module graph** [type: feature] [source: plan-wider-tool-catalog-20261216] | L | items/catalog-s2-module-graph.md |
| `catalog-s2-import-cycles` | Medium | catalog-s2-module-graph | **BLOCKED: operator contract approval pending** — **s2 import cycles** [type: feature] [source: plan-wider-tool-catalog-20261216] | L | items/catalog-s2-import-cycles.md |
| `catalog-s2-layer-rules` | Medium | catalog-s2-module-graph | **BLOCKED: operator contract approval pending** — **s2 layer rules** [type: feature] [source: plan-wider-tool-catalog-20261216] | L | items/catalog-s2-layer-rules.md |
| `catalog-s2-complexity` | Medium | catalog-s2-contract-decision | **BLOCKED: operator contract approval pending** — **s2 complexity** [type: feature] [source: plan-wider-tool-catalog-20261216] | L | items/catalog-s2-complexity.md |
| `catalog-s2-coupling` | Medium | catalog-s2-module-graph | **BLOCKED: operator contract approval pending** — **s2 coupling** [type: feature] [source: plan-wider-tool-catalog-20261216] | L | items/catalog-s2-coupling.md |
| `catalog-s2-cohesion` | Medium | catalog-s2-contract-decision | **BLOCKED: operator contract approval pending** — **s2 cohesion** [type: feature] [source: plan-wider-tool-catalog-20261216] | L | items/catalog-s2-cohesion.md |
| `catalog-s2-unused-symbols` | Medium | catalog-s2-module-graph | **BLOCKED: operator contract approval pending** — **s2 unused symbols** [type: feature] [source: plan-wider-tool-catalog-20261216] | L | items/catalog-s2-unused-symbols.md |
| `catalog-s2-unused-imports` | Medium | catalog-s2-contract-decision | **BLOCKED: operator contract approval pending** — **s2 unused imports** [type: feature] [source: plan-wider-tool-catalog-20261216] | L | items/catalog-s2-unused-imports.md |
| `catalog-s2-duplicate-code` | Medium | catalog-s2-contract-decision | **BLOCKED: operator contract approval pending** — **s2 duplicate code** [type: feature] [source: plan-wider-tool-catalog-20261216] | L | items/catalog-s2-duplicate-code.md |
| `catalog-s2-type-coverage` | Medium | catalog-s2-contract-decision | **BLOCKED: operator contract approval pending** — **s2 type coverage** [type: feature] [source: plan-wider-tool-catalog-20261216] | L | items/catalog-s2-type-coverage.md |
| `catalog-s2-test-references` | Medium | catalog-s2-module-graph | **BLOCKED: operator contract approval pending** — **s2 test references** [type: feature] [source: plan-wider-tool-catalog-20261216] | L | items/catalog-s2-test-references.md |
| `catalog-s2-semantic-grep` | Medium | catalog-s2-contract-decision | **BLOCKED: operator contract approval pending** — **s2 semantic grep** [type: feature] [source: plan-wider-tool-catalog-20261216] | L | items/catalog-s2-semantic-grep.md |
| `catalog-s3-preview-builder` | Medium | catalog-s3-contract-decision | **BLOCKED: operator contract approval pending** — **s3 preview builder** [type: feature] [source: plan-wider-tool-catalog-20261216] | L | items/catalog-s3-preview-builder.md |
| `catalog-s3-import-cleanup` | Medium | catalog-s3-preview-builder | **BLOCKED: operator contract approval pending** — **s3 import cleanup** [type: feature] [source: plan-wider-tool-catalog-20261216] | L | items/catalog-s3-import-cleanup.md |
| `catalog-s3-diagnostic-fixes` | Medium | catalog-s3-preview-builder | **BLOCKED: operator contract approval pending** — **s3 diagnostic fixes** [type: feature] [source: plan-wider-tool-catalog-20261216] | L | items/catalog-s3-diagnostic-fixes.md |
| `catalog-s3-add-import` | Medium | catalog-s3-diagnostic-fixes | **BLOCKED: operator contract approval pending** — **s3 add import** [type: feature] [source: plan-wider-tool-catalog-20261216] | L | items/catalog-s3-add-import.md |
| `catalog-s3-refactor-edits` | Medium | catalog-s3-preview-builder | **BLOCKED: operator contract approval pending** — **s3 refactor edits** [type: feature] [source: plan-wider-tool-catalog-20261216] | L | items/catalog-s3-refactor-edits.md |
| `catalog-s3-format-edits` | Medium | catalog-s3-preview-builder | **BLOCKED: operator contract approval pending** — **s3 format edits** [type: feature] [source: plan-wider-tool-catalog-20261216] | L | items/catalog-s3-format-edits.md |
| `catalog-s4-operation-transaction` | Medium | catalog-s4-contract-decision | **BLOCKED: operator contract approval pending** — **s4 operation transaction** [type: feature] [source: plan-wider-tool-catalog-20261216] | L | items/catalog-s4-operation-transaction.md |
| `catalog-s4-move-file` | Medium | catalog-s4-operation-transaction | **BLOCKED: operator contract approval pending** — **s4 move file** [type: feature] [source: plan-wider-tool-catalog-20261216] | L | items/catalog-s4-move-file.md |
| `catalog-s4-caller-edits` | Medium | catalog-s4-operation-transaction | **BLOCKED: operator contract approval pending** — **s4 caller edits** [type: feature] [source: plan-wider-tool-catalog-20261216] | L | items/catalog-s4-caller-edits.md |
<!-- | id | Pri | — | **Title** — deliverable [type: …] [source: …] | S | items/<id>.md | -->

## Low

| id | pri | deps | do | size | detail |
|----|-----|------|----|------|--------|
| `diagnostics-tool-followups` | Low | — | **BLOCKED: D8 surfaces/representation.** **Classify external diagnostic paths** [type: defect] [source: s1-read-surface-review-20260923] | M | items/diagnostics-tool-followups.md |
| `projects-seeing-materializes-all` | Low | — | **BLOCKED: D6 fourteen-file implementation budget.** **Avoid unrelated fan-out materialization** — Cold discovery/design approved; implement after authorization. [type: defect] [source: remediation-20261216] | M | items/projects-seeing-materializes-all.md |
| `publish-release-tooling` | Low | publish-plugin-packaging | **Add release workflow and version tooling** — a tag-triggered npm publish workflow plus release-cut/bump/publish-preflight skills keeping package and plugin versions in lockstep. [type: chore] [source: publish-readiness-20260924] | M | items/publish-release-tooling.md |
| `test-scratch-leak-trigger` | Low | — | **Find why one loaded run leaked 8 scratch dirs** — a 2026-09-24 full run under 100% host CPU left 8 intact .tmp-* dirs (afterEach never ran); setup now purges and warns, so catch the next one with a full log and fix the cause. [type: test] [source: deflake-20260924] | S | items/test-scratch-leak-trigger.md |
| `ci-guidance-dead-pointers` | Low | — | **BLOCKED: backlog.mjs cannot edit the Refs footer.** Repoint the backlog footer merge-gate link. [type: docs] [source: remediation-20261214] | S | items/ci-guidance-dead-pointers.md |
| `mcp-e2e-initialize-timeout` | Low | — | **Find why one stdio initialize exceeded 10 s** — The cause of the timeout is established from a captured log, or the row closes after loaded runs show no recurrence. [type: test] [source: remediation-20261214] | S | items/mcp-e2e-initialize-timeout.md |
| `symbol-info-cycle-any-ts56` | Low | — | **BLOCKED: TS5.6 preservation design/compiler prerequisite.** **Keep recursive types truthful without losing ordinary type detail** [type: defect] [source: remediation-20261216] | S | items/symbol-info-cycle-any-ts56.md |
| `workspace-load-failed-project-absolute` | Low | — | **BLOCKED: D8 public response-path approval pending.** **Return failed projects as workspace-relative paths** — Align contained load/status failure paths with fan-outs. [type: bug] [source: remediation-20261214] | S | items/workspace-load-failed-project-absolute.md |
| `uncoded-host-errors` | Low | — | **BLOCKED: operator approval of new public error codes.** Give the remaining named host errors codes. [type: bug] [source: remediation-20261214] | L | items/uncoded-host-errors.md |
| `diagnostic-summary-tail-accounting` | Low | — | **BLOCKED: D8 name/units/zero presence.** **Expose diagnostic-code omission accounting** [type: defect] [source: s1-read-surface-review-20260923] | S | items/diagnostic-summary-tail-accounting.md |
| `ts7-spike-metric-ranges` | Low | — | BLOCKED: original run receipts not located. **Recompute historical spike ranges** — Establish provenance then align claimed runs. [type: docs] [source: backlog-remediate-20260924T201124Z] | S | items/ts7-spike-metric-ranges.md |
<!-- | id | Pri | — | **Title** — deliverable [type: …] [source: …] | S | items/<id>.md | -->

## Defer

<!-- Explicitly parked. Record WHY in the `do` cell. -->

| id | pri | deps | do | size | detail |
|----|-----|------|----|------|--------|
<!-- | id | Pri | — | **Title** — why parked + unblock trigger [type: …] [source: …] | — | — | -->

<!-- Example rows (each kept comment-wrapped so parsers/lint ignore them; uncomment-and-edit to use): -->
<!-- | bl-0001 | High | — | **Bundle corporate actions into price backfill** — add the shared fetcher so splits/dividends ride with raw prices. [type: defect] [source: data-path-review-20260608] | M | items/bl-0001.md | -->
<!-- | bl-0002 | Defer | — | **Revisit ETF intraday cache** — parked until a profiling pass shows the read path is hot. Weaker evidence — single self-audit. [type: enhancement] [source: self-audit-20260601] | — | — | -->

## Refs

- `ai_docs/workflow.md` — session workflow and backlog closure
- `ai_docs/architecture.md` — current system architecture
- `ai_docs/items/` — per-row implementation detail (Anchors/Acceptance/Evidence); seed new files from `templates/items.md`
- `../CI_POLICY.md` — merge gating policy

# Backlog

<!-- purpose: Open work only. Slim-index format — triage in the table, implementation detail in items/<id>.md. Sync rows on ship. -->
<!-- scope: in-repo -->

**updated_at:** 2026-10-20T18:05:18Z

<!-- Replace the updated_at value above with a FULL ISO 8601 datetime on every change.
     Date-only values (2026-01-01) are INVALID — they invite placeholder drift. -->

## Agent contract

| | |
|---|---|
| **Scope** | This file lists unfinished work only. It is not a changelog. |
| **MUST** | Write rows via the only sanctioned writer, **not** by hand-editing this file: `node ~/.claude/scripts/backlog.mjs <add\|close\|update\|note\|restore\|touch> <repo-root> …` (absolute path — the script is NOT in the repo; run `backlog.mjs --help` for flags). It lint-checks transactionally, keeps the slim row + `items/<id>.md` in lockstep, and bumps `updated_at`. If Node or the writer is unavailable, stop and report the blocker; non-v15 requires `/doc-audit initial`. |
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
| `ts7-refusal-actionable` | High | — | BLOCKED: operator approval for the public error identity is pending. **Make the TypeScript version refusal coded and actionable** — add a dedicated error that names the found version, supported range, and fallback. [type: dx] [source: retro-20260927] | M | items/ts7-refusal-actionable.md |
| `ts7-workspace-model` | High | ts7-lsp-client | BLOCKED: transport proof and graph/lifecycle approvals pending. **Map workspace_load onto tsc --lsp** — define didOpen, build the project graph and bound ancestor config loading. [type: feature] [source: ts7-lsp-spike-20260924] | M | items/ts7-workspace-model.md |
| `ts7-read-tools` | High | ts7-workspace-model | **Serve the read tools from `tsc --lsp`** — references, implementations (LanguageService-equivalent filters), call hierarchy, workspace symbol, definitions/document symbols, pull diagnostics; TS 7 gaps stated in the result; two-backend parity test. [type: feature] [source: ts7-lsp-spike-20260924] | M | items/ts7-read-tools.md |
| `ts7-rename-pipeline` | High | ts7-workspace-model | **Feed `textDocument/rename` into the preview/apply/undo pipeline** — convert the LSP WorkspaceEdit to the existing `EditPreview` so apply, verify, revert and the diagnostics delta work unchanged on TS 7. [type: feature] [source: ts7-lsp-spike-20260924] | S | items/ts7-rename-pipeline.md |
| `ts7-unstable-gaps` | High | ts7-read-tools, ts7-version-dispatch | **Fill the TS 7 gaps LSP cannot serve** — `type_hierarchy`, `get_syntax_tree`, structured `symbol_info` and the `find_references` write/type-position flags via `typescript/unstable/*`, version-guarded. [type: feature] [source: ts7-lsp-spike-20260924] | L | items/ts7-unstable-gaps.md |
| `ts7-version-dispatch` | High | ts7-read-tools, ts7-rename-pipeline, ts7-refusal-actionable | **Route TypeScript >= 7 workspaces to the LSP backend** — replace the >= 7 refusal with dispatch, return a coded unsupported error for tools with no LSP handler, and prove this repo's own workspace loads. [type: feature] [source: ts7-lsp-spike-20260924] | M | items/ts7-version-dispatch.md |
| `ts7-matrix-tree` | High | ts7-version-dispatch | **Run the version-matrix suites on a TypeScript 7 tree** — add 7.x to the single `VERSIONS` list, give every contract-table row a TS 7 expectation, and move the suites' JS-API calls to backend-neutral checks. [type: test] [source: ts7-lsp-spike-20260924] | L | items/ts7-matrix-tree.md |
| `ts7-lsp-client` | High | — | BLOCKED: native RC graceful shutdown unverified — **Build the TS 7 LSP client** — re-derive pinned lifecycle and ship only with exact-head green proof. [type: feature] [source: ts7-lsp-spike-20260924] | M | items/ts7-lsp-client.md |
| `rename-private-field-drops-hash` | High | — | **Keep the # when renaming a private field** — rename_preview on a `#name` member keeps it private, or refuses with an existing coded error. [type: bug] [source: remediation-20261214] | S | items/rename-private-field-drops-hash.md |
<!-- | id | Pri | — | **Title** — deliverable [type: …] [source: …] | S | items/<id>.md | -->

## Medium

| id | pri | deps | do | size | detail |
|----|-----|------|----|------|--------|
| `plan-wider-tool-catalog` | Medium | — | **Write plans for catalog slices S2-S5** — S1 (read surface) is built. Remaining: S2 analysis/ module (+semantic_grep), S3 LanguageService edit tools, S4 file operations, S5 LRU eviction + layer-5 worktree tests; roadmap in the S1 design doc. [type: docs] [source: plan-closeout-2026-09-23] | — | — |
| `mcp-cancel-ignored` | Medium | — | **BLOCKED: V3/D6 cancellation contract and scope approval pending.** Propagate explicit cancellation with safe worker cleanup; reviewed plan needs cooperative granularity and 12 files. [type: defect] [source: remediation-plan-review-20261210] | M | items/mcp-cancel-ignored.md |
| `mcp-cancel-falsy-request-id` | Medium | — | **BLOCKED: awaiting upstream SDK backport (typescript-sdk PR 3044), else operator choice.** Cancel falsy request IDs. [type: defect] [source: remediation-20261214] | M | items/mcp-cancel-falsy-request-id.md |
| `resolver-noresolve-test-ancestor-check` | Medium | — | **Make the unresolvable-typescript test ignore unrelated node_modules** — The ancestor guard fails only when an ancestor could actually resolve `typescript`, not on any `node_modules` directory. [type: test] [source: remediation-20261214] | S | items/resolver-noresolve-test-ancestor-check.md |
| `npm-audit-lockfile-advisories` | Medium | — | **Refresh the lockfile for current npm advisories** — `npm audit` reports no advisory with an available fix, and the gates pass. [type: chore] [source: remediation-20261214] | S | items/npm-audit-lockfile-advisories.md |
<!-- | id | Pri | — | **Title** — deliverable [type: …] [source: …] | S | items/<id>.md | -->

## Low

| id | pri | deps | do | size | detail |
|----|-----|------|----|------|--------|
| `readme-over-private-warn-budget` | Low | — | **Decide README.md size policy** — root README stays over the private-repo 600-token warn budget (under the 1200 hard cap); no docs/ dir exists yet to offload its tool-table/safety-properties content to. [type: docs] [source: doc-audit-refresh-20260923] | S | items/readme-over-private-warn-budget.md |
| `type-hierarchy-followups` | Low | — | **Tidy type_hierarchy and cover its edges** — Non-type target gives supers [] but overrides as subs; collect/skipSelf duplicates queries.ts; SuperRef crosses worker into tools; cap, multi-project and external-base tests missing. [type: cleanup] [source: s1-read-surface-review-20260923] | M | items/type-hierarchy-followups.md |
| `locate-relativizer-followups` | Low | — | **Fix locate and relativizer edges** — relativizer garbles paths under a symlinked root; locate cuts surrogate pairs in the src trim and lets `line` beat `position`; documentSymbols drops children silently; at() matches substrings. [type: defect] [source: s1-read-surface-review-20260923] | M | items/locate-relativizer-followups.md |
| `diagnostics-tool-followups` | Low | — | **Close diagnostics tool gaps** — diagnostic_details: spanless diagnostics, uncapped messages, no `external` on related paths, related cap untested. project_diagnostics: unmarked top-N tail, loose `files` validation, owner rule undocumented. [type: defect] [source: s1-read-surface-review-20260923] | M | items/diagnostics-tool-followups.md |
| `cap-upper-bound` | Low | — | **BLOCKED: operator sign-off to raise the tools/list byte ceiling.** Bound the cap argument. [type: defect] [source: remediation-20261214] | S | items/cap-upper-bound.md |
| `rename-same-name-noop` | Low | — | **Refuse a same-name rename** — rename_preview with newName equal to the current name stages an editId with an empty diff; answer a coded no-op instead. [type: bug] [source: mcp-surface-audit-20260924] | S | items/rename-same-name-noop.md |
| `host-error-codes` | Low | — | **BLOCKED: D8 public error identities pending approval.** Add named NothingToRevert, UnknownApplySequence and WorkerNotRunning errors with next-minor ADR/migration. [type: defect] [source: remediation-plan-review-20261210] | M | items/host-error-codes.md |
| `worker-handler-any-escape-hatches` | Low | — | **Type the remaining compiler any aliases** — `type Ts = any` in three worker handlers plus `getLanguageService()`/`getProgram(): any`; replace with structural types like RenameLanguageService. [type: defect] [source: backlog-remediate-20260924T150322Z] | M | items/worker-handler-any-escape-hatches.md |
| `projects-seeing-materializes-all` | Low | — | **Stop fan-outs materializing every project** — projectsSeeing builds every program, so under the new LRU cap each fan-out re-materializes evicted projects; pre-filter before getProgram. [type: enhancement] [source: backlog-remediate-20260924T150322Z] | S | items/projects-seeing-materializes-all.md |
| `publish-release-tooling` | Low | publish-plugin-packaging | **Add release workflow and version tooling** — a tag-triggered npm publish workflow plus release-cut/bump/publish-preflight skills keeping package and plugin versions in lockstep. [type: chore] [source: publish-readiness-20260924] | M | items/publish-release-tooling.md |
| `ci-macos-leg` | Low | — | **Add macOS to the CI matrix** — CI runs Windows and Ubuntu only; add macos-latest and fix or document any path-handling failures. [type: test] [source: publish-readiness-20260924] | S | items/ci-macos-leg.md |
| `publish-contract-care-switch` | Low | publish-plugin-packaging | **BLOCKED: operator edits the global Repo posture table.** Repo records contract-care; the global posture table does not. [type: docs] [source: remediation-20261214] | S | items/publish-contract-care-switch.md |
| `empty-graph-error-code` | Low | — | **BLOCKED: operator approval of a new public error code.** Give EmptyGraphError a worker error code. [type: bug] [source: remediation-20261214] | S | items/empty-graph-error-code.md |
| `request-path-named-errors` | Low | — | **BLOCKED: operator approval of new public error codes.** Name the worker request-path bare throws. [type: bug] [source: remediation-20261214] | M | items/request-path-named-errors.md |
| `rename-difflimit-coded-error` | Low | — | **Code the rename diffLimit validation error** — tools/rename.ts throws a bare Error for an invalid diffLimit; throw the named InvalidArgument-style error the other tool inputs use and test it. [type: bug] [source: request-path-bare-throws] | S | items/rename-difflimit-coded-error.md |
| `bare-throw-guard-scope` | Low | request-path-named-errors, rename-difflimit-coded-error | **Widen the bare-throw structural guard** — it scans only src/worker/handlers/; cover the request-path files and the `throw Error(` / `reject(new Error(` forms, and give the registry-parity guard a synthetic failing case. [type: test] [source: request-path-bare-throws] | S | items/bare-throw-guard-scope.md |
| `registry-kind-collision-guard` | Low | — | **Reject a worker group kind equal to a lifecycle kind** — the handler registry accepts a group kind that shadows a lifecycle kind; reject it at registration with a test. [type: bug] [source: request-path-bare-throws] | S | items/registry-kind-collision-guard.md |
| `ts7-spike-driver-defects` | Low | — | **Fix the TS 7 spike driver POSIX and error-diff gaps** — scripts/ts7-lsp-spike.mjs reports leftover processes as unknown on every clean POSIX run (ps --ppid) and diffs a backend diagnostics error as SAME; fix both and recompute the doc ranges. [type: bug] [source: backlog-remediate-20260924T201124Z] | S | items/ts7-spike-driver-defects.md |
| `symbol-info-type-truncation` | Low | — | **Stop symbol_info truncating long types** — symbol_info renders types and signatures with the compiler default formatting, which elides long types as `...`; set NoTruncation with an explicit output bound. [type: defect] [source: backlog-remediate-20260924T201124Z] | S | items/symbol-info-type-truncation.md |
| `tsconfig-references-shape` | Low | — | **Validate the tsconfig references shape** — readConfigTracked maps references with no shape check, so `"references": 5` throws a bare TypeError and fails the whole load; report it as InvalidTsconfig. [type: bug] [source: backlog-remediate-20260924T201124Z] | S | items/tsconfig-references-shape.md |
| `test-scratch-leak-trigger` | Low | — | **Find why one loaded run leaked 8 scratch dirs** — a 2026-09-24 full run under 100% host CPU left 8 intact .tmp-* dirs (afterEach never ran); setup now purges and warns, so catch the next one with a full log and fix the cause. [type: test] [source: deflake-20260924] | S | items/test-scratch-leak-trigger.md |
| `ci-changes-job-push-event-residue` | Low | — | **Simplify the `changes` classify step to the pull_request range** — add an explicit workflow_dispatch fallback; the push-event `PUSH_BEFORE`/`PUSH_AFTER` branch has no event to serve since PR #135 removed the push trigger. [type: cleanup] [source: pr-135-ci-pr-only-20261109] | S | items/ci-changes-job-push-event-residue.md |
| `ci-docs-quoted-filenames` | Low | — | **Classify quoted Markdown filenames correctly** — use raw changed paths so eligible Unicode filenames can use the docs-only lane. Preserve mixed and unknown diff checks. [type: bug] [source: docs-only-gate-guidance-review] | S | items/ci-docs-quoted-filenames.md |
| `ci-guidance-dead-pointers` | Low | — | **BLOCKED: backlog.mjs cannot edit the Refs footer.** Repoint the backlog footer merge-gate link. [type: docs] [source: remediation-20261214] | S | items/ci-guidance-dead-pointers.md |
| `lexer-slash-context-followups` | Low | — | **Resolve two slash contexts** — preserve division after bare of and postfix non-null and regex after for-of and prefix not. [type: bug] [source: lexer-member-cold-review] | S | items/lexer-slash-context-followups.md |
| `post-merge-build-status` | Low | — | **Expose automatic rebuild failures** — preserve failed npm-build status in the post-merge hook and verify successful/no-op paths. [type: defect] [source: remediation-recovery-20261210] | S | items/post-merge-build-status.md |
| `mcp-e2e-initialize-timeout` | Low | — | **Find why one stdio initialize exceeded 10 s** — The cause of the timeout is established from a captured log, or the row closes after loaded runs show no recurrence. [type: test] [source: remediation-20261214] | S | items/mcp-e2e-initialize-timeout.md |
| `stale-agent-docs` | Low | — | **Correct stale agent docs** — The addenda no longer says no MCP server applies or names the absent bsweep-state.mjs, and the audit note no longer says there is no CI. [type: docs] [source: remediation-20261214] | S | items/stale-agent-docs.md |
| `junction-root-lib-hit-not-readdressable` | Low | — | **Let lib hits under a junction root be addressed again** — A relative path returned for a library hit under a junction or symlink root can be passed back to a position tool. [type: bug] [source: remediation-20261214] | M | items/junction-root-lib-hit-not-readdressable.md |
| `lexer-slash-grammar-cases` | Low | lexer-slash-context-followups | **Handle slash after await, yield and type arguments** — A divisor is addressable after `await` or `yield` used as identifiers and after a type-argument `>`, or the limit is documented as accepted. [type: bug] [source: remediation-20261214] | S | items/lexer-slash-grammar-cases.md |
| `supervisor-stderr-utf8-chunk-split` | Low | — | **Decode worker stderr across chunk boundaries** — A UTF-8 sequence split across two stderr chunks is decoded intact. [type: bug] [source: remediation-20261214] | S | items/supervisor-stderr-utf8-chunk-split.md |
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

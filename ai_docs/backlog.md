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
| `zod-validation-availability-advisory` | Critical | — | **Patch Zod validation memory exhaustion** — raise the direct Zod floor to a patched release and verify the audited lock and CI. [type: security] [source: ghsa-mrhx-c7xc-m3w5] | M | items/zod-validation-availability-advisory.md |
<!-- | id | Pri | — | **Title** — deliverable [type: …] [source: …] | S | items/<id>.md | -->

## High

| id | pri | deps | do | size | detail |
|----|-----|------|----|------|--------|
| `ts7-refusal-actionable` | High | ts7-refused-fixture | **Make the TypeScript version refusal coded and actionable** — out-of-range TS raises a bare `[TsResolution]` with no remediation; add a dedicated coded error that names the found version, the supported range and the fallback. [type: dx] [source: retro-20260927] | M | items/ts7-refusal-actionable.md |
| `ts7-lsp-client` | High | — | **Build the TS 7 LSP client** — an `src/lsp/` client for the workspace's own `tsc --lsp --stdio`: framing, bounded lifecycle, server-request answers, pinned native-exe resolution, URI→`pathKey`. [type: feature] [source: ts7-lsp-spike-20260924] | M | items/ts7-lsp-client.md |
| `ts7-workspace-model` | High | ts7-lsp-client | **Map workspace_load onto `tsc --lsp`** — one LSP process per TS 7 workspace, a decided didOpen strategy, host-owned project graph, and a guard or bound on typescript-go loading ancestor tsconfigs. [type: feature] [source: ts7-lsp-spike-20260924] | M | items/ts7-workspace-model.md |
| `ts7-read-tools` | High | ts7-workspace-model, ts7-degraded-result-field | **Serve the read tools from `tsc --lsp`** — references, implementations (LanguageService-equivalent filters), call hierarchy, workspace symbol, definitions/document symbols, pull diagnostics; TS 7 gaps stated in the result; two-backend parity test. [type: feature] [source: ts7-lsp-spike-20260924] | M | items/ts7-read-tools.md |
| `ts7-rename-pipeline` | High | ts7-workspace-model | **Feed `textDocument/rename` into the preview/apply/undo pipeline** — convert the LSP WorkspaceEdit to the existing `EditPreview` so apply, verify, revert and the diagnostics delta work unchanged on TS 7. [type: feature] [source: ts7-lsp-spike-20260924] | S | items/ts7-rename-pipeline.md |
| `ts7-unstable-gaps` | High | ts7-read-tools, ts7-version-dispatch | **Fill the TS 7 gaps LSP cannot serve** — `type_hierarchy`, `get_syntax_tree`, structured `symbol_info` and the `find_references` write/type-position flags via `typescript/unstable/*`, version-guarded. [type: feature] [source: ts7-lsp-spike-20260924] | L | items/ts7-unstable-gaps.md |
| `ts7-version-dispatch` | High | ts7-read-tools, ts7-rename-pipeline, ts7-refusal-actionable, ts7-range-published, ts7-refused-fixture | **Route TypeScript >= 7 workspaces to the LSP backend** — replace the >= 7 refusal with dispatch, return a coded unsupported error for tools with no LSP handler, and prove this repo's own workspace loads. [type: feature] [source: ts7-lsp-spike-20260924] | M | items/ts7-version-dispatch.md |
| `ts7-matrix-tree` | High | ts7-version-dispatch, matrix-versions-single-source | **Run the version-matrix suites on a TypeScript 7 tree** — add 7.x to the single `VERSIONS` list, give every contract-table row a TS 7 expectation, and move the suites' JS-API calls to backend-neutral checks. [type: test] [source: ts7-lsp-spike-20260924] | L | items/ts7-matrix-tree.md |
| `ts7-refused-fixture` | High | — | **Move the always-refused test workspace off the repo root** — runtime and supervisor tests load this repo's own TS 7 tsconfig as the workspace that must be refused; give them a below-floor fixture that stays refused after `ts7-version-dispatch`. [type: test] [source: ts7-lsp-spike-20260924] | S | items/ts7-refused-fixture.md |
| `ts7-range-published` | High | — | **Publish the supported TypeScript range** — `SERVER_INSTRUCTIONS` and `server_info` never state it, so agents learn the range only from a refused load; state it, derived from the resolver's version constants. [type: dx] [source: retro-20260927] | S | items/ts7-range-published.md |
| `ts7-degraded-result-field` | High | — | **Carry backend degradation notes through the read-result shapers** — `src/tools/shape.ts` and `enclosing_symbol` rebuild each result from fixed fields, so a TS 7 handler's "unavailable on this backend" note is dropped; add one optional shared field. [type: feature] [source: ts7-lsp-spike-20260924] | M | items/ts7-degraded-result-field.md |
| `mcp-sdk-oauth-advisory` | High | — | **MCP SDK OAuth advisory** — Upgrade the owning dependency and lock to resolve GHSA-6qxp-vccf-f47h; verify the full matrix. [type: security] [source: validation-gate-20261020] | M | items/mcp-sdk-oauth-advisory.md |
| `source-map-offset-advisory` | High | — | **Source map offset advisory** — Upgrade the owning dependency and lock to resolve GHSA-68fv-2mgg-jv7q; verify the full matrix. [type: security] [source: validation-gate-20261020] | M | items/source-map-offset-advisory.md |
<!-- | id | Pri | — | **Title** — deliverable [type: …] [source: …] | S | items/<id>.md | -->

## Medium

| id | pri | deps | do | size | detail |
|----|-----|------|----|------|--------|
| `plan-wider-tool-catalog` | Medium | — | **Write plans for catalog slices S2-S5** — S1 (read surface) is built. Remaining: S2 analysis/ module (+semantic_grep), S3 LanguageService edit tools, S4 file operations, S5 LRU eviction + layer-5 worktree tests; roadmap in the S1 design doc. [type: docs] [source: plan-closeout-2026-09-23] | — | — |
| `publish-ts7-strategy` | Medium | — | **Decide the TypeScript 7 strategy before publishing** — the server refuses TS 7 (no JS API); record an operator decision (unsupported / second backend / wait) and state it in the README. [type: decision] [source: publish-readiness-20260924] | S | items/publish-ts7-strategy.md |
| `matrix-install-typed-import` | Medium | — | **Type the imports of `test/matrix/install.mjs`** — two test files import it under `@ts-expect-error`; enable `allowJs` in `tsconfig.test.json` and drop both suppressions. [type: test] [source: retro-20260927] | S | items/matrix-install-typed-import.md |
| `matrix-versions-single-source` | Medium | matrix-install-typed-import | **Give the version matrix one `VERSIONS` list** — `test/helpers/matrix.ts:4` repeats the installer's list, so a version added only to the installer is installed but never tested; re-export the installer's list. [type: test] [source: retro-20260927] | S | items/matrix-versions-single-source.md |
| `hono-static-path-advisory` | Medium | — | **Hono static path advisory** — Upgrade the owning dependency and lock to resolve GHSA-5r4p-p66f-jhc7; verify the full matrix. [type: security] [source: validation-gate-20261020] | M | items/hono-static-path-advisory.md |
| `docs-only-gate-guidance` | Medium | — | **Correct docs-only CI guidance** — Align the agent bootstrap gate-skip claim with the always-running workflow gate. [type: bug] [source: repo-search-pilot-20261121] | S | items/docs-only-gate-guidance.md |
<!-- | id | Pri | — | **Title** — deliverable [type: …] [source: …] | S | items/<id>.md | -->

## Low

| id | pri | deps | do | size | detail |
|----|-----|------|----|------|--------|
| `readme-over-private-warn-budget` | Low | — | **Decide README.md size policy** — root README stays over the private-repo 600-token warn budget (under the 1200 hard cap); no docs/ dir exists yet to offload its tool-table/safety-properties content to. [type: docs] [source: doc-audit-refresh-20260923] | S | items/readme-over-private-warn-budget.md |
| `type-hierarchy-followups` | Low | — | **Tidy type_hierarchy and cover its edges** — Non-type target gives supers [] but overrides as subs; collect/skipSelf duplicates queries.ts; SuperRef crosses worker into tools; cap, multi-project and external-base tests missing. [type: cleanup] [source: s1-read-surface-review-20260923] | M | items/type-hierarchy-followups.md |
| `locate-relativizer-followups` | Low | — | **Fix locate and relativizer edges** — relativizer garbles paths under a symlinked root; locate cuts surrogate pairs in the src trim and lets `line` beat `position`; documentSymbols drops children silently; at() matches substrings. [type: defect] [source: s1-read-surface-review-20260923] | M | items/locate-relativizer-followups.md |
| `diagnostics-tool-followups` | Low | — | **Close diagnostics tool gaps** — diagnostic_details: spanless diagnostics, uncapped messages, no `external` on related paths, related cap untested. project_diagnostics: unmarked top-N tail, loose `files` validation, owner rule undocumented. [type: defect] [source: s1-read-surface-review-20260923] | M | items/diagnostics-tool-followups.md |
| `cap-upper-bound` | Low | — | **Bound the cap argument** — capField (tools/schema.ts) has no maximum, so an agent can request an unbounded payload; pick a maximum and pin it with a test. [type: defect] [source: s1-final-review-20260923] | S | items/cap-upper-bound.md |
| `engines-check-coverage` | Low | — | **Test the Node engines check and sync the lockfile** — assertSupportedNode refusal branches never run; package-lock root lacks the engines field. [type: defect] [source: backlog-remediate-20260924T034007Z] | S | items/engines-check-coverage.md |
| `workspace-load-config-sniff` | Low | — | **Harden workspace_load config sniffing** — read failures read as not-a-config, trailing-comma strip rewrites strings, a non-file tsconfig.json is reported missing. [type: defect] [source: backlog-remediate-20260924T034007Z] | S | items/workspace-load-config-sniff.md |
| `rename-same-name-noop` | Low | — | **Refuse a same-name rename** — rename_preview with newName equal to the current name stages an editId with an empty diff; answer a coded no-op instead. [type: bug] [source: mcp-surface-audit-20260924] | S | items/rename-same-name-noop.md |
| `symbol-search-substring-claim` | Low | — | **Correct the symbol_search "substring" claim** — TypeScript matches substrings only at word starts (`rived` finds no `Derived`); say so in the description and S1 design. [type: docs] [source: mcp-surface-audit-20260924] | S | items/symbol-search-substring-claim.md |
| `host-error-codes` | Low | — | **Code the host-thrown errors** — "Nothing to revert", "No applied edit with sequence N" and "worker … not running" are bare Errors with no [code]; give them named classes and codes. [type: defect] [source: mcp-surface-audit-20260924] | M | items/host-error-codes.md |
| `worker-handler-any-escape-hatches` | Low | — | **Type the remaining compiler any aliases** — `type Ts = any` in three worker handlers plus `getLanguageService()`/`getProgram(): any`; replace with structural types like RenameLanguageService. [type: defect] [source: backlog-remediate-20260924T150322Z] | M | items/worker-handler-any-escape-hatches.md |
| `projects-seeing-materializes-all` | Low | — | **Stop fan-outs materializing every project** — projectsSeeing builds every program, so under the new LRU cap each fan-out re-materializes evicted projects; pre-filter before getProgram. [type: enhancement] [source: backlog-remediate-20260924T150322Z] | S | items/projects-seeing-materializes-all.md |
| `server-issue-text-duplicates-sdk` | Low | — | **Use the SDK zod issue formatter** — server.ts issueText hand-copies the SDK getParseErrorMessage and already differs on empty paths; import it or pin exact parity. [type: cleanup] [source: backlog-remediate-20260924T150322Z] | S | items/server-issue-text-duplicates-sdk.md |
| `gitignore-worktrees-dir` | Low | — | **Ignore the .worktrees/ directory** — plan and sweep worktrees show as untracked in the primary checkout and break clean checks; add .worktrees/ to .gitignore. [type: chore] [source: backlog-remediate-20260924T150322Z] | S | items/gitignore-worktrees-dir.md |
| `publish-release-tooling` | Low | publish-plugin-packaging | **Add release workflow and version tooling** — a tag-triggered npm publish workflow plus release-cut/bump/publish-preflight skills keeping package and plugin versions in lockstep. [type: chore] [source: publish-readiness-20260924] | M | items/publish-release-tooling.md |
| `ci-macos-leg` | Low | — | **Add macOS to the CI matrix** — CI runs Windows and Ubuntu only; add macos-latest and fix or document any path-handling failures. [type: test] [source: publish-readiness-20260924] | S | items/ci-macos-leg.md |
| `publish-contract-care-switch` | Low | publish-plugin-packaging | **Switch to contract-care at first publish** — record contract-care mode (ADR + migration note for surface breaks) in AGENTS.md; operator updates the Directive #4 public set. [type: docs] [source: publish-readiness-20260924] | S | items/publish-contract-care-switch.md |
| `empty-graph-error-code` | Low | — | **Give EmptyGraphError a worker error code** — a workspace resolving to zero file-bearing projects reaches the agent as Unknown; map EmptyGraphError in CODE_BY_ERROR_NAME and pin it with a test. [type: bug] [source: request-path-bare-throws] | S | items/empty-graph-error-code.md |
| `request-path-named-errors` | Low | — | **Name the worker request-path bare throws** — bare Errors in compiler/edits, core/splice and worker/entry cross IPC as Unknown; replace them with named classes mapped in the worker error-code map. [type: bug] [source: request-path-bare-throws] | M | items/request-path-named-errors.md |
| `rename-difflimit-coded-error` | Low | — | **Code the rename diffLimit validation error** — tools/rename.ts throws a bare Error for an invalid diffLimit; throw the named InvalidArgument-style error the other tool inputs use and test it. [type: bug] [source: request-path-bare-throws] | S | items/rename-difflimit-coded-error.md |
| `bare-throw-guard-scope` | Low | request-path-named-errors, rename-difflimit-coded-error | **Widen the bare-throw structural guard** — it scans only src/worker/handlers/; cover the request-path files and the `throw Error(` / `reject(new Error(` forms, and give the registry-parity guard a synthetic failing case. [type: test] [source: request-path-bare-throws] | S | items/bare-throw-guard-scope.md |
| `registry-kind-collision-guard` | Low | — | **Reject a worker group kind equal to a lifecycle kind** — the handler registry accepts a group kind that shadows a lifecycle kind; reject it at registration with a test. [type: bug] [source: request-path-bare-throws] | S | items/registry-kind-collision-guard.md |
| `type-hierarchy-subs-quoted-names` | Low | — | **Keep quoted and computed implementations in type_hierarchy subs** — type_hierarchy filters subtypes with isIdentifierText(hit.text), the filter find_implementations dropped; share the declaration-name predicate. [type: bug] [source: backlog-remediate-20260924T201124Z] | S | items/type-hierarchy-subs-quoted-names.md |
| `workspace-load-path-echo` | Low | — | **Bound the path echoed by workspace_load errors** — WorkspaceLoadError messages interpolate the agent-supplied path verbatim, so a huge path yields a huge error; reuse the echo() truncation from request-errors. [type: dx] [source: backlog-remediate-20260924T201124Z] | S | items/workspace-load-path-echo.md |
| `lexer-keyword-member-division` | Low | — | **Treat a keyword-named member before / as an operand** — The position lexer reads `a.of / b / c` as a regex (keyword check ignores a preceding `.`); treat a member name as an operand and fix Known limits. [type: bug] [source: backlog-remediate-20260924T201124Z] | S | items/lexer-keyword-member-division.md |
| `ts7-spike-driver-defects` | Low | — | **Fix the TS 7 spike driver POSIX and error-diff gaps** — scripts/ts7-lsp-spike.mjs reports leftover processes as unknown on every clean POSIX run (ps --ppid) and diffs a backend diagnostics error as SAME; fix both and recompute the doc ranges. [type: bug] [source: backlog-remediate-20260924T201124Z] | S | items/ts7-spike-driver-defects.md |
| `known-limits-single-source` | Low | — | **Keep the Known-limits paragraph in one place** — The Known-limits paragraph is copied verbatim in AGENTS.md and ai_docs/architecture.md, so every limit change edits both (and drifts); make one the source and point the other at it. [type: docs] [source: backlog-remediate-20260924T201124Z] | S | items/known-limits-single-source.md |
| `symbol-info-type-truncation` | Low | — | **Stop symbol_info truncating long types** — symbol_info renders types and signatures with the compiler default formatting, which elides long types as `...`; set NoTruncation with an explicit output bound. [type: defect] [source: backlog-remediate-20260924T201124Z] | S | items/symbol-info-type-truncation.md |
| `agents-md-stale-facts` | Low | — | **Correct stale facts in AGENTS.md** — AGENTS.md says the repo has no remote and states TOOLS_LIST_BYTES_CEILING as 23800; origin exists and the live ceiling is 21548. Correct both. [type: docs] [source: backlog-remediate-20260924T201124Z] | S | items/agents-md-stale-facts.md |
| `apply-warning-absolute-paths` | Low | — | **Relativize the unchecked-files warning of apply results** — The diagnosticsDelta warning lists unchecked files as absolute paths while every other writer field is now workspace-relative; relativize it the same way. [type: dx] [source: backlog-remediate-20260924T201124Z] | M | items/apply-warning-absolute-paths.md |
| `tsconfig-references-shape` | Low | — | **Validate the tsconfig references shape** — readConfigTracked maps references with no shape check, so `"references": 5` throws a bare TypeError and fails the whole load; report it as InvalidTsconfig. [type: bug] [source: backlog-remediate-20260924T201124Z] | S | items/tsconfig-references-shape.md |
| `test-scratch-leak-trigger` | Low | — | **Find why one loaded run leaked 8 scratch dirs** — a 2026-09-24 full run under 100% host CPU left 8 intact .tmp-* dirs (afterEach never ran); setup now purges and warns, so catch the next one with a full log and fix the cause. [type: test] [source: deflake-20260924] | S | items/test-scratch-leak-trigger.md |
| `ci-changes-job-push-event-residue` | Low | — | **Simplify the `changes` classify step to the pull_request range** — add an explicit workflow_dispatch fallback; the push-event `PUSH_BEFORE`/`PUSH_AFTER` branch has no event to serve since PR #135 removed the push trigger. [type: cleanup] [source: pr-135-ci-pr-only-20261109] | S | items/ci-changes-job-push-event-residue.md |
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

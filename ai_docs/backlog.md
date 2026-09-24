# Backlog

<!-- purpose: Open work only. Slim-index format — triage in the table, implementation detail in items/<id>.md. Sync rows on ship. -->
<!-- scope: in-repo -->

**updated_at:** 2026-09-24T20:15:29Z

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
<!-- | id | Pri | — | **Title** — deliverable [type: …] [source: …] | S | items/<id>.md | -->

## Medium

| id | pri | deps | do | size | detail |
|----|-----|------|----|------|--------|
| `plan-wider-tool-catalog` | Medium | — | **Write plans for catalog slices S2-S5** — S1 (read surface) is built. Remaining: S2 analysis/ module (+semantic_grep), S3 LanguageService edit tools, S4 file operations, S5 LRU eviction + layer-5 worktree tests; roadmap in the S1 design doc. [type: docs] [source: plan-closeout-2026-09-23] | — | — |
| `publish-ts7-strategy` | Medium | — | **Decide the TypeScript 7 strategy before publishing** — the server refuses TS 7 (no JS API); record an operator decision (unsupported / second backend / wait) and state it in the README. [type: decision] [source: publish-readiness-20260924] | S | items/publish-ts7-strategy.md |
| `publish-plugin-packaging` | Medium | — | **Package as an npm module and Claude Code plugin** — un-private package.json, bin/files, LICENSE, and .claude-plugin manifests launching a pinned npm version, mirroring Roslyn-Backed-MCP. [type: chore] [source: publish-readiness-20260924] | M | items/publish-plugin-packaging.md |
| `worker-debug-kinds` | Medium | — | **Gate the boom/crash debug kinds** — the production worker serves test-only kinds that throw or process.exit; serve them only under a test gate. [type: security] [source: s1-final-review-20260923] | S | items/worker-debug-kinds.md |
| `worker-max-old-space-size` | Medium | — | **Apply the designed per-worker heap cap** — the design promises a documented --max-old-space-size per worker but fork passes no execArgv; add a configurable flag and a test. [type: defect] [source: backlog-remediate-20260924T150322Z] | S | items/worker-max-old-space-size.md |
| `ts7-lsp-backend-spike` | Medium | — | **Spike a TS 7 backend over tsc --lsp** — drive the workspace’s own TS 7 language server through references/rename/implementation/call hierarchy/symbols/diagnostics, compare with the 6.x backend, write up go/no-go. [type: spike] [source: publish-ts7-strategy] | S | items/ts7-lsp-backend-spike.md |
<!-- | id | Pri | — | **Title** — deliverable [type: …] [source: …] | S | items/<id>.md | -->

## Low

| id | pri | deps | do | size | detail |
|----|-----|------|----|------|--------|
| `readme-over-private-warn-budget` | Low | — | **Decide README.md size policy** — root README stays over the private-repo 600-token warn budget (under the 1200 hard cap); no docs/ dir exists yet to offload its tool-table/safety-properties content to. [type: docs] [source: doc-audit-refresh-20260923] | S | items/readme-over-private-warn-budget.md |
| `runtime-read-dead-code` | Low | — | **Delete Runtime.read and #flagExternal** — Runtime.read and #flagExternal have no production callers now that tools use Runtime.query. Move the three tests that use them onto rt.query and delete both. [type: cleanup] [source: s1-read-surface-review-20260923] | S | items/runtime-read-dead-code.md |
| `position-lexer-hardening` | Low | — | **Harden the position token lexer** — core/position.ts mis-lexes regex literals (quote/backtick/`//` inside), `\r\n` string continuation, `#!` shebang and NBSP/U+FEFF identifiers. Fix and update the documented limit. [type: defect] [source: s1-read-surface-review-20260923] | S | items/position-lexer-hardening.md |
| `smoke-non-vacuous` | Low | — | **Make the smoke assertions non-vacuous** — The find_implementations and project_diagnostics smoke assertions pass trivially on clean real repos. Probe a class/interface found via symbol_search and run a whole-workspace project_diagnostics. [type: chore] [source: s1-read-surface-review-20260923] | S | items/smoke-non-vacuous.md |
| `find-implementations-non-identifier-names` | Low | — | **Keep quoted and computed member implementations** — find_implementations filters with isIdentifierText(hit.text), silently dropping quoted/computed member names (`'x'(){}`, `[Symbol.iterator]`). Filter by declaration-name role instead. [type: defect] [source: s1-read-surface-review-20260923] | M | items/find-implementations-non-identifier-names.md |
| `type-hierarchy-followups` | Low | — | **Tidy type_hierarchy and cover its edges** — Non-type target gives supers [] but overrides as subs; collect/skipSelf duplicates queries.ts; SuperRef crosses worker into tools; cap, multi-project and external-base tests missing. [type: cleanup] [source: s1-read-surface-review-20260923] | M | items/type-hierarchy-followups.md |
| `callers-callees-followups` | Low | — | **Tidy callers_callees and cover its edges** — callers_callees computes projectsSeeing for direction "callees"; a module-level hit's src shows line 1 text; fromSpans is not surfaced; cap, external callee and direction "both" are untested. [type: cleanup] [source: s1-read-surface-review-20260923] | S | items/callers-callees-followups.md |
| `get-syntax-tree-followups` | Low | — | **Fix get_syntax_tree edge cases** — Root SourceFile line uses getStart (skips leading comments); the depth-first cap starves later statements; a JSDoc region has a gap; a non-integer `line` reports LineOutOfRange instead of InvalidArgument. [type: defect] [source: s1-read-surface-review-20260923] | S | items/get-syntax-tree-followups.md |
| `enclosing-symbol-followups` | Low | — | **Fix enclosing_symbol anchor edges** — Without text it ignores a `using` prefix, anchors on any first non-prefix token, tokenizes the whole file per call. Test `export default class {`, `const {a,b}=o`, multi-line `const {`. [type: defect] [source: s1-read-surface-review-20260923] | S | items/enclosing-symbol-followups.md |
| `locate-relativizer-followups` | Low | — | **Fix locate and relativizer edges** — relativizer garbles paths under a symlinked root; locate cuts surrogate pairs in the src trim and lets `line` beat `position`; documentSymbols drops children silently; at() matches substrings. [type: defect] [source: s1-read-surface-review-20260923] | M | items/locate-relativizer-followups.md |
| `diagnostics-tool-followups` | Low | — | **Close diagnostics tool gaps** — diagnostic_details: spanless diagnostics, uncapped messages, no `external` on related paths, related cap untested. project_diagnostics: unmarked top-N tail, loose `files` validation, owner rule undocumented. [type: defect] [source: s1-read-surface-review-20260923] | M | items/diagnostics-tool-followups.md |
| `symbol-info-followups` | Low | — | **Polish symbol_info output and tests** — Constructor signatures lack `new`, overloads repeat in `type`, default exports report name `default`; no overload or generics tests. [type: defect] [source: s1-read-surface-review-20260923] | S | items/symbol-info-followups.md |
| `cap-upper-bound` | Low | — | **Bound the cap argument** — capField (tools/schema.ts) has no maximum, so an agent can request an unbounded payload; pick a maximum and pin it with a test. [type: defect] [source: s1-final-review-20260923] | S | items/cap-upper-bound.md |
| `symbol-info-alias-kind` | Low | — | **Report the imported kind at an import use site** — symbol_info resolves an import for type/declaredAt but kind stays the quick-info 'alias'; report the imported declaration's kind. [type: defect] [source: s1-final-fix-wave-20260923] | S | items/symbol-info-alias-kind.md |
| `noowner-broken-at-build` | Low | — | **Name broken projects in NoOwner** — a file of a sibling broken at build has no owner; the NoOwner error lists only healthy projects, hiding the real cause. Name the broken tsconfig(s). [type: defect] [source: s1-final-fix-wave-20260923] | S | items/noowner-broken-at-build.md |
| `rebuild-drops-lastgood-node` | Low | — | **Keep a broken sibling's last-good node across a repair rebuild** — repairing one broken config rebuilds the whole graph and drops another currently-broken project's last-good host. [type: bug] [source: s1-fix-wave-review-20260923] | M | items/rebuild-drops-lastgood-node.md |
| `broken-intermediate-descendants-unnamed` | Low | — | **Name projects hidden below a broken intermediate tsconfig** — descendants of a config broken at build are dropped with no entry in failed. [type: bug] [source: s1-fix-wave-review-20260923] | S | items/broken-intermediate-descendants-unnamed.md |
| `repair-cycle-fails-fanouts` | Low | — | **Report a repair-introduced reference cycle in failed instead of failing every fan-out** — TsconfigCycle after a rebuild is rethrown on every refresh. [type: bug] [source: s1-fix-wave-review-20260923] | S | items/repair-cycle-fails-fanouts.md |
| `document-symbols-source-order` | Low | — | **Return document_symbols in source order** — the description promises source order but the list is the navigation tree's alphabetical order, so a capped list is not the file's first N declarations. Sort by start before capping. [type: bug] [source: field-test-20260924] | S | items/document-symbols-source-order.md |
| `position-text-echo-unbounded` | Low | — | **Truncate echoed input in SymbolNotOnLine** — a 100000-char text is echoed whole, making a 100 KB error; cap the echo. [type: dx] [source: field-test-20260924] | S | items/position-text-echo-unbounded.md |
| `writer-results-agent-shape` | Low | — | **Give writer results the read-tool shape** — apply/revert list absolute files and diagnostics deltas carry raw start offsets, so they cannot chain into diagnostic_details. Relativize files; report line/character. [type: dx] [source: field-test-20260924] | M | items/writer-results-agent-shape.md |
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

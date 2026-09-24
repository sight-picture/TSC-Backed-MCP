# Backlog

<!-- purpose: Open work only. Slim-index format — triage in the table, implementation detail in items/<id>.md. Sync rows on ship. -->
<!-- scope: in-repo -->

**updated_at:** 2026-09-24T13:15:08Z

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
| `position-keyword-retarget` | Medium | — | **Stop keyword `text` re-targeting position tools** — `text:"export"` makes rename_preview stage a rename of the adjacent function; refuse reserved words with the identifiers on the line. [type: bug] [source: mcp-surface-audit-20260924] | M | items/position-keyword-retarget.md |
| `tool-input-unknown-keys` | Medium | — | **Reject unknown tool arguments** — misspelled optional params (`filter`, `limit`) are silently stripped and the call succeeds unfiltered; refuse unknown keys with the valid names. [type: bug] [source: mcp-surface-audit-20260924] | S | items/tool-input-unknown-keys.md |
| `missing-file-reported-as-noowner` | Medium | — | **Report missing files as FileNotFound** — a typo path answers NoOwner (reads) or silent `unchecked` (project_diagnostics files); check existence first and return a coded not-found error. [type: bug] [source: mcp-surface-audit-20260924] | M | items/missing-file-reported-as-noowner.md |
| `symbol-search-library-declarations` | Medium | — | **Make includeDeclarations reach node_modules** — symbol_search passes excludeLibFiles=true always, so includeDeclarations never finds package declarations (useState: 0 hits). [type: bug] [source: field-test-20260924] | S | items/symbol-search-library-declarations.md |
<!-- | id | Pri | — | **Title** — deliverable [type: …] [source: …] | S | items/<id>.md | -->

## Low

| id | pri | deps | do | size | detail |
|----|-----|------|----|------|--------|
| `tsconfig-graph-cycle-coverage` | Low | — | **Cover tsconfig reference cycles and use a Set for onPath** — self, mutual and long cycles are untested and the onPath membership scan is O(n^2) in graph depth. [type: defect] [source: graph-and-ownership-hardening] | S | items/tsconfig-graph-cycle-coverage.md |
| `registry-error-codes` | Low | — | **Give workspace-registry errors tool-layer codes** — WorkspaceIdRequiredError and AmbiguousWorkspaceError are plain Error subclasses with no code to branch on. [type: defect] [source: graph-and-ownership-hardening] | S | items/registry-error-codes.md |
| `worker-error-code-map-hardening` | Low | — | **Harden the worker error-code map** — an object-literal lookup resolves prototype keys to functions, and four of seven classes have no test pinning their code. [type: defect] [source: backlog-remediate-20260923T032216Z] | S | items/worker-error-code-map-hardening.md |
| `structural-guard-handle-alias-evasion` | Low | — | **Close the injected-handle guard alias and generic evasions** — a type alias or a generic annotation never reaches handleBindings. [type: defect] [source: backlog-remediate-20260923T032216Z] | S | items/structural-guard-handle-alias-evasion.md |
| `normalize-path-relative-branch-tests` | Low | — | **Pin normalizePath relative and drive-relative branches** — the deliberate no-clamp branch and the empty-string fallback have no tests, and the rooted-ness predicate is spelled twice. [type: chore] [source: backlog-remediate-20260923T032216Z] | S | items/normalize-path-relative-branch-tests.md |
| `tool-annotation-hints-incomplete` | Low | — | **Declare openWorldHint false** — only two of four MCP annotation hints are set, so every tool on this closed-world server advertises possible external reach. [type: defect] [source: backlog-remediate-20260923T032216Z] | S | items/tool-annotation-hints-incomplete.md |
| `compiler-edits-any-escape-hatch` | Low | — | **Replace `type Ls = any` in compiler/edits** — an unexplained any alias disables the strict tsc gate across every LanguageService call in the rename-edit builder. [type: defect] [source: backlog-remediate-20260923T032216Z] | S | items/compiler-edits-any-escape-hatch.md |
| `sweep-addenda-stale-facts` | Low | — | **Refresh stale facts in the sweep addenda** — cited file sizes drifted and the changelogConvention note claims CHANGELOG.md does not exist yet. [type: docs] [source: backlog-remediate-20260923T032216Z] | S | items/sweep-addenda-stale-facts.md |
| `readme-over-private-warn-budget` | Low | — | **Decide README.md size policy** — root README stays over the private-repo 600-token warn budget (under the 1200 hard cap); no docs/ dir exists yet to offload its tool-table/safety-properties content to. [type: docs] [source: doc-audit-refresh-20260923] | S | items/readme-over-private-warn-budget.md |
| `lru-eviction-materialized-projects` | Low | — | **Add LRU eviction of materialized LanguageServices** — cap per-worker materialized projects, evict oldest-first, pin any project with an outstanding editId. [type: enhancement] [source: plan-closeout-2026-09-21-tsc-mcp-spine] | M | items/lru-eviction-materialized-projects.md |
| `layer5-worktree-apply-roundtrip` | Low | — | **Add layer-5 apply round-trip tests in junctioned worktrees** — junction-graft TradeWise's gitignored deps into a disposable worktree so rename_apply/revert can run against it without touching the primary checkout. [type: test] [source: plan-closeout-2026-09-21-tsc-mcp-spine] | S | items/layer5-worktree-apply-roundtrip.md |
| `source-text-bom-raw-char` | Low | — | **Write the BOM constant as an escape** — src/core/source-text.ts holds a raw invisible U+FEFF in the BOM constant; write it as an escape so it is visible in review. [type: cleanup] [source: s1-read-surface-review-20260923] | S | items/source-text-bom-raw-char.md |
| `request-path-bare-throws` | Low | — | **Name the remaining request-path bare throws** — Bare Errors in compiler/edits, splice, worker/entry and tools/rename cross IPC as Unknown. Name them, widen the structural guard, reject registry/lifecycle kind collisions. [type: defect] [source: s1-read-surface-review-20260923] | L | items/request-path-bare-throws.md |
| `runtime-read-dead-code` | Low | — | **Delete Runtime.read and #flagExternal** — Runtime.read and #flagExternal have no production callers now that tools use Runtime.query. Move the three tests that use them onto rt.query and delete both. [type: cleanup] [source: s1-read-surface-review-20260923] | S | items/runtime-read-dead-code.md |
| `position-lexer-hardening` | Low | — | **Harden the position token lexer** — core/position.ts mis-lexes regex literals (quote/backtick/`//` inside), `\r\n` string continuation, `#!` shebang and NBSP/U+FEFF identifiers. Fix and update the documented limit. [type: defect] [source: s1-read-surface-review-20260923] | S | items/position-lexer-hardening.md |
| `tools-list-schema-dedup` | Low | — | **Shrink the tools/list schema payload** — tools/list is 23744 bytes; find_references 1795, rename_preview 1662, callers_callees 1486 (schema ~75-80% of each). Dedupe repeated position-field text, measure the real SDK size, then lower the ceiling. [type: enhancement] [source: s1-read-surface-review-20260923] | M | items/tools-list-schema-dedup.md |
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
| `worker-debug-kinds` | Low | — | **Gate the boom/crash debug kinds** — the production worker serves test-only kinds that throw or process.exit; serve them only under a test gate. [type: security] [source: s1-final-review-20260923] | S | items/worker-debug-kinds.md |
| `rebuild-drops-lastgood-node` | Low | — | **Keep a broken sibling's last-good node across a repair rebuild** — repairing one broken config rebuilds the whole graph and drops another currently-broken project's last-good host. [type: bug] [source: s1-fix-wave-review-20260923] | M | items/rebuild-drops-lastgood-node.md |
| `broken-intermediate-descendants-unnamed` | Low | — | **Name projects hidden below a broken intermediate tsconfig** — descendants of a config broken at build are dropped with no entry in failed. [type: bug] [source: s1-fix-wave-review-20260923] | S | items/broken-intermediate-descendants-unnamed.md |
| `repair-cycle-fails-fanouts` | Low | — | **Report a repair-introduced reference cycle in failed instead of failing every fan-out** — TsconfigCycle after a rebuild is rethrown on every refresh. [type: bug] [source: s1-fix-wave-review-20260923] | S | items/repair-cycle-fails-fanouts.md |
| `document-symbols-source-order` | Low | — | **Return document_symbols in source order** — the description promises source order but the list is the navigation tree's alphabetical order, so a capped list is not the file's first N declarations. Sort by start before capping. [type: bug] [source: field-test-20260924] | S | items/document-symbols-source-order.md |
| `position-text-echo-unbounded` | Low | — | **Truncate echoed input in SymbolNotOnLine** — a 100000-char text is echoed whole, making a 100 KB error; cap the echo. [type: dx] [source: field-test-20260924] | S | items/position-text-echo-unbounded.md |
| `writer-results-agent-shape` | Low | — | **Give writer results the read-tool shape** — apply/revert list absolute files and diagnostics deltas carry raw start offsets, so they cannot chain into diagnostic_details. Relativize files; report line/character. [type: dx] [source: field-test-20260924] | M | items/writer-results-agent-shape.md |
| `ci-posix-leg` | Low | — | **Make the suite POSIX-portable and add an ubuntu CI leg** — CI runs windows-latest only because 4 tests assume win32 semantics. [type: chore] [source: backlog-remediate-20260924T034007Z] | S | items/ci-posix-leg.md |
| `engines-check-coverage` | Low | — | **Test the Node engines check and sync the lockfile** — assertSupportedNode refusal branches never run; package-lock root lacks the engines field. [type: defect] [source: backlog-remediate-20260924T034007Z] | S | items/engines-check-coverage.md |
| `workspace-load-config-sniff` | Low | — | **Harden workspace_load config sniffing** — read failures read as not-a-config, trailing-comma strip rewrites strings, a non-file tsconfig.json is reported missing. [type: defect] [source: backlog-remediate-20260924T034007Z] | S | items/workspace-load-config-sniff.md |
| `rename-same-name-noop` | Low | — | **Refuse a same-name rename** — rename_preview with newName equal to the current name stages an editId with an empty diff; answer a coded no-op instead. [type: bug] [source: mcp-surface-audit-20260924] | S | items/rename-same-name-noop.md |
| `surface-copy-gaps` | Low | — | **Close MCP surface copy gaps** — add initialize `instructions` (bootstrap + ast-grep route the design promises) and describe the 5 bare params; drop the stale revert.ts undo comment. [type: dx] [source: mcp-surface-audit-20260924] | M | items/surface-copy-gaps.md |
| `symbol-search-substring-claim` | Low | — | **Correct the symbol_search "substring" claim** — TypeScript matches substrings only at word starts (`rived` finds no `Derived`); say so in the description and S1 design. [type: docs] [source: mcp-surface-audit-20260924] | S | items/symbol-search-substring-claim.md |
| `host-error-codes` | Low | — | **Code the host-thrown errors** — "Nothing to revert", "No applied edit with sequence N" and "worker … not running" are bare Errors with no [code]; give them named classes and codes. [type: defect] [source: mcp-surface-audit-20260924] | M | items/host-error-codes.md |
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

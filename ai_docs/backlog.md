# Backlog

<!-- purpose: Open work only. Slim-index format — triage in the table, implementation detail in items/<id>.md. Sync rows on ship. -->
<!-- scope: in-repo -->

**updated_at:** 2026-09-23T14:36:38Z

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
| `no-ci-workflow` | Medium | — | **Run the documented gate in CI** — no `.github/workflows/` exists, so `npm run typecheck && npm test` is enforced only where an agent chooses to run it. [type: chore] [source: backlog-remediate-20260923T032216Z] | S | items/no-ci-workflow.md |
| `vitest-hook-timeout-flake` | Medium | — | **Set hookTimeout in vitest.config** — testTimeout is 30s but hooks keep the 10s default, so worker-spawning beforeEach hooks time out under load and redden unrelated gates. [type: defect] [source: backlog-remediate-20260923T032216Z] | S | items/vitest-hook-timeout-flake.md |
| `revert-path-error-laundering` | Medium | — | **Stop #revert laundering PathEscapeError into a conflict** — the commit path rethrows it, the revert path pushes it to conflicted; the revert-path encoding rethrow is also untested. [type: defect] [source: backlog-remediate-20260923T032216Z] | S | items/revert-path-error-laundering.md |
| `rename-preview-unreadable-masking` | Medium | — | **Stop masking an unreadable file as empty text in rename_preview** — buildRenamePreview splices against `?? ""`, the same shape just removed from checkedPosition. [type: defect] [source: backlog-remediate-20260923T032216Z] | S | items/rename-preview-unreadable-masking.md |
| `plan-wider-tool-catalog` | Medium | — | **Write the wider-catalog plan** — design/plan the remaining 36 read + 26 mutating tools (incl. file operations and the analysis/ module) beyond the 13-tool spine; spec lives in the design doc. [type: docs] [source: plan-closeout-2026-09-23] | — | — |
<!-- | id | Pri | — | **Title** — deliverable [type: …] [source: …] | S | items/<id>.md | -->

## Low

| id | pri | deps | do | size | detail |
|----|-----|------|----|------|--------|
| `package-engines` | Low | — | **Declare supported Node in package.json** — README says developed on Node 24 but nothing declares or enforces it. [type: docs] [source: inline-phase-review-20260921] | S | items/package-engines.md |
| `broken-tsconfig-policy` | Low | — | **Attribute and unify broken-tsconfig behaviour** — a config that stops parsing mid-session makes find_references/rename_preview throw a bare compiler message while other reads answer from the stale set. [type: defect] [source: inline-fix-rereview-20260921] | M | items/broken-tsconfig-policy.md |
| `evicted-editid-message` | Low | — | **Say why an editId is unknown** — an id evicted by the 25-preview cap, consumed by an apply, or never issued all read "unknown editId". [type: enhancement] [source: inline-fix-rereview-20260921] | S | items/evicted-editid-message.md |
| `preview-diff-limit-units` | Low | — | **Make diffLimit and diffBytes comparable and surrogate-safe** — diffLimit counts UTF-16 characters, diffBytes counts UTF-8 bytes, and the slice can cut a surrogate pair. [type: defect] [source: inline-fix-rereview-20260921] | S | items/preview-diff-limit-units.md |
| `runtime-duplication-cleanup` | Low | — | **Extract two shared helpers in Runtime** — assertWithinRoot/PathEscapeError check and workspace-teardown sequence are each duplicated once. [type: cleanup] [source: backlog-remediate-20260922T115026Z] | S | items/runtime-duplication-cleanup.md |
| `tsconfig-graph-cycle-coverage` | Low | — | **Cover tsconfig reference cycles and use a Set for onPath** — self, mutual and long cycles are untested and the onPath membership scan is O(n^2) in graph depth. [type: defect] [source: graph-and-ownership-hardening] | S | items/tsconfig-graph-cycle-coverage.md |
| `ownership-deterministic-candidates` | Low | — | **Sort AmbiguousOwnerError candidates deterministically** — the candidate list is emitted in owner-scan order, so the error message varies with project order. [type: defect] [source: graph-and-ownership-hardening] | S | items/ownership-deterministic-candidates.md |
| `registry-error-codes` | Low | — | **Give workspace-registry errors tool-layer codes** — WorkspaceIdRequiredError and AmbiguousWorkspaceError are plain Error subclasses with no code to branch on. [type: defect] [source: graph-and-ownership-hardening] | S | items/registry-error-codes.md |
| `worker-error-code-map-hardening` | Low | — | **Harden the worker error-code map** — an object-literal lookup resolves prototype keys to functions, and four of seven classes have no test pinning their code. [type: defect] [source: backlog-remediate-20260923T032216Z] | S | items/worker-error-code-map-hardening.md |
| `structural-guard-handle-alias-evasion` | Low | — | **Close the injected-handle guard alias and generic evasions** — a type alias or a generic annotation never reaches handleBindings. [type: defect] [source: backlog-remediate-20260923T032216Z] | S | items/structural-guard-handle-alias-evasion.md |
| `normalize-path-relative-branch-tests` | Low | — | **Pin normalizePath relative and drive-relative branches** — the deliberate no-clamp branch and the empty-string fallback have no tests, and the rooted-ness predicate is spelled twice. [type: chore] [source: backlog-remediate-20260923T032216Z] | S | items/normalize-path-relative-branch-tests.md |
| `tool-annotation-hints-incomplete` | Low | — | **Declare openWorldHint false** — only two of four MCP annotation hints are set, so every tool on this closed-world server advertises possible external reach. [type: defect] [source: backlog-remediate-20260923T032216Z] | S | items/tool-annotation-hints-incomplete.md |
| `compiler-edits-any-escape-hatch` | Low | — | **Replace `type Ls = any` in compiler/edits** — an unexplained any alias disables the strict tsc gate across every LanguageService call in the rename-edit builder. [type: defect] [source: backlog-remediate-20260923T032216Z] | S | items/compiler-edits-any-escape-hatch.md |
| `handlers-ad-hoc-error-class` | Low | — | **Give handler-local failures a named error class** — bare `throw new Error` sites can only ever map to WorkerErrorCode Unknown now that codes cross the IPC. [type: enhancement] [source: backlog-remediate-20260923T032216Z] | M | items/handlers-ad-hoc-error-class.md |
| `sweep-addenda-stale-facts` | Low | — | **Refresh stale facts in the sweep addenda** — cited file sizes drifted and the changelogConvention note claims CHANGELOG.md does not exist yet. [type: docs] [source: backlog-remediate-20260923T032216Z] | S | items/sweep-addenda-stale-facts.md |
| `readme-over-private-warn-budget` | Low | — | **Decide README.md size policy** — root README stays over the private-repo 600-token warn budget (under the 1200 hard cap); no docs/ dir exists yet to offload its tool-table/safety-properties content to. [type: docs] [source: doc-audit-refresh-20260923] | S | items/readme-over-private-warn-budget.md |
| `lru-eviction-materialized-projects` | Low | — | **Add LRU eviction of materialized LanguageServices** — cap per-worker materialized projects, evict oldest-first, pin any project with an outstanding editId. [type: enhancement] [source: plan-closeout-2026-09-21-tsc-mcp-spine] | M | items/lru-eviction-materialized-projects.md |
| `layer5-worktree-apply-roundtrip` | Low | — | **Add layer-5 apply round-trip tests in junctioned worktrees** — junction-graft TradeWise's gitignored deps into a disposable worktree so rename_apply/revert can run against it without touching the primary checkout. [type: test] [source: plan-closeout-2026-09-21-tsc-mcp-spine] | S | items/layer5-worktree-apply-roundtrip.md |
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

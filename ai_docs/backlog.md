# Backlog

<!-- purpose: Open work only. Slim-index format — triage in the table, implementation detail in items/<id>.md. Sync rows on ship. -->
<!-- scope: in-repo -->

**updated_at:** 2026-09-23T03:23:35Z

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
| `undo-persist-surface-warnings` | Medium | — | **Surface undo-state persist failures as ApplyResult warnings** — saveUndoState swallows failures silently instead of mirroring invalidate()'s warning pattern. [type: defect] [source: backlog-remediate-20260922T115026Z] | M | items/undo-persist-surface-warnings.md |
| `undo-restore-integration-test` | Medium | — | **Add a Runtime-level integration test for undo-state restore-across-restart** — the load()/apply.ts persistence wiring has no end-to-end regression coverage. [type: chore] [source: backlog-remediate-20260922T115026Z] | S | items/undo-restore-integration-test.md |
<!-- | id | Pri | — | **Title** — deliverable [type: …] [source: …] | S | items/<id>.md | -->

## Low

| id | pri | deps | do | size | detail |
|----|-----|------|----|------|--------|
| `paths-normalize-edge-cases` | Low | — | **Fix normalizePath edge cases** — UNC roots lose a leading slash, C:/../x becomes a relative path, add(C:/tsconfig.json) yields rootDir C:. [type: defect] [source: whole-branch-review-20260921] | M | items/paths-normalize-edge-cases.md |
| `splice-numeric-validation` | Low | — | **Validate finite integer spans in applyChanges** — NaN/Infinity/fractional start or length pass the bounds check and corrupt the sort. [type: defect] [source: whole-branch-review-20260921] | S | items/splice-numeric-validation.md |
| `diagnostics-delta-duplicate-start` | Low | — | **Report the right instance for duplicated diagnostics** — diagnosticsDelta reports an arbitrary occurrence (its start) when the same diagnostic occurs several times. [type: defect] [source: whole-branch-review-20260921] | S | items/diagnostics-delta-duplicate-start.md |
| `caps-hardening` | Low | — | **Harden capList** — untested cap validation (negative, fractional, NaN, Infinity), the untruncated path returns the same array reference, and the result carries no cap or omitted count. [type: defect] [source: whole-branch-review-20260921] | S | items/caps-hardening.md |
| `edit-store-cleanup` | Low | — | **Tidy EditStore** — remove the remaining non-null assertions in commit, cover the retry-scan corner (file at before content produced by a later apply) and assert which cause each revert-failure key carries. [type: defect] [source: whole-branch-review-20260921] | S | items/edit-store-cleanup.md |
| `utf16-source-text` | Low | — | **Decide UTF-16 source support** — FileWriter.read decodes as UTF-8 while ts.sys.readFile decodes UTF-16; such files fail closed as drift, and source-text.ts claims parity. [type: defect] [source: whole-branch-review-20260921] | M | items/utf16-source-text.md |
| `worker-error-codes-over-ipc` | Low | — | **Carry structured error codes across the worker IPC** — worker-side errors reach the host as plain Error with a [ws] prefix, so clients cannot distinguish NotRenameable, InvalidIdentifier, NoOwner or TS-refused. [type: enhancement] [source: whole-branch-review-20260921] | M | items/worker-error-codes-over-ipc.md |
| `structural-guard-remainder` | Low | — | **Close the remaining structural-guard gaps** — writes through child_process, FileHandle.write, barrel re-exports of FileWriter from an allowed module, and tools declared through a helper rather than a literal name/readOnly pair. [type: defect] [source: inline-phase-review-20260921] | S | items/structural-guard-remainder.md |
| `workspace-close-annotation` | Low | — | **Decide workspace_close's annotation** — it is advertised readOnlyHint true while killing a worker and discarding staged edits and undo history; making it a writer would hide it in read-only mode. [type: defect] [source: inline-phase-review-20260921] | S | items/workspace-close-annotation.md |
| `document-symbols-shape` | Low | — | **Cap document_symbols and drop import bindings** — the result is uncapped and includes import specifiers as top-level symbols. [type: enhancement] [source: inline-phase-review-20260921] | S | items/document-symbols-shape.md |
| `position-check-cost` | Low | — | **Stop re-reading the file for every position check** — checkedPosition reads the whole file from disk per read call and reports an unreadable file as range [0, 0]. [type: defect] [source: inline-phase-review-20260921] | S | items/position-check-cost.md |
| `server-info-indirection` | Low | — | **Remove server_info's dead handler indirection** — run() only calls handler(), and one test uses handler directly. [type: cleanup] [source: inline-phase-review-20260921] | S | items/server-info-indirection.md |
| `package-engines` | Low | — | **Declare supported Node in package.json** — README says developed on Node 24 but nothing declares or enforces it. [type: docs] [source: inline-phase-review-20260921] | S | items/package-engines.md |
| `broken-tsconfig-policy` | Low | — | **Attribute and unify broken-tsconfig behaviour** — a config that stops parsing mid-session makes find_references/rename_preview throw a bare compiler message while other reads answer from the stale set. [type: defect] [source: inline-fix-rereview-20260921] | M | items/broken-tsconfig-policy.md |
| `evicted-editid-message` | Low | — | **Say why an editId is unknown** — an id evicted by the 25-preview cap, consumed by an apply, or never issued all read "unknown editId". [type: enhancement] [source: inline-fix-rereview-20260921] | S | items/evicted-editid-message.md |
| `preview-diff-limit-units` | Low | — | **Make diffLimit and diffBytes comparable and surrogate-safe** — diffLimit counts UTF-16 characters, diffBytes counts UTF-8 bytes, and the slice can cut a surrogate pair. [type: defect] [source: inline-fix-rereview-20260921] | S | items/preview-diff-limit-units.md |
| `agents-md-known-limits-stale` | Low | — | **Fix stale Known-limits line in AGENTS.md** — still claims references/rename are owner-only after cross-project-refs-rename shipped cross-project search. [type: docs] [source: backlog-remediate-20260922T115026Z] | S | items/agents-md-known-limits-stale.md |
| `runtime-duplication-cleanup` | Low | — | **Extract two shared helpers in Runtime** — assertWithinRoot/PathEscapeError check and workspace-teardown sequence are each duplicated once. [type: cleanup] [source: backlog-remediate-20260922T115026Z] | S | items/runtime-duplication-cleanup.md |
| `tsconfig-graph-cycle-coverage` | Low | — | **Cover tsconfig reference cycles and use a Set for onPath** — self, mutual and long cycles are untested and the onPath membership scan is O(n^2) in graph depth. [type: defect] [source: graph-and-ownership-hardening] | S | items/tsconfig-graph-cycle-coverage.md |
| `ownership-deterministic-candidates` | Low | — | **Sort AmbiguousOwnerError candidates deterministically** — the candidate list is emitted in owner-scan order, so the error message varies with project order. [type: defect] [source: graph-and-ownership-hardening] | S | items/ownership-deterministic-candidates.md |
| `registry-error-codes` | Low | — | **Give workspace-registry errors tool-layer codes** — WorkspaceIdRequiredError and AmbiguousWorkspaceError are plain Error subclasses with no code to branch on. [type: defect] [source: graph-and-ownership-hardening] | S | items/registry-error-codes.md |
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

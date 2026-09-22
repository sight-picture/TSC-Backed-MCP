# Workflow
<!-- purpose: Session-start checklist, git workflow, multi-agent rules, doc-update and backlog-closure expectations. -->

## Session start checklist

Mirrors `../AGENTS.md` §Session Start (Required) — read these before doing work:

1. `ai_docs/design/2026-09-21-tsc-mcp-design.md` (binding design authority)
2. The **Amendments** table at the top of `ai_docs/plans/2026-09-21-tsc-mcp-spine.md` (overrides the plan's own task snippets)
3. `ai_docs/backlog.md`

## Git workflow

- **Commit style:** Conventional Commits — `type(scope): description` (e.g. `fix(edit-store): bound staged previews`, `docs(agents): record diagnosticsDelta ownership`). Observed types: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`.
- **Branch naming:**
  - `/backlog-remediate` executor legs: `remediation/<initiative-id>`, one isolated worktree under `.worktrees/<initiative-id>` per branch.
  - Ad-hoc/plan-selection work: `chore/<short-name>`.
- **Merge strategy:** squash (PRs land as one commit referencing the PR number, e.g. `7e8dd1f chore(backlog): seed backlog-sweep addenda for TSC-Backed-MCP (#2)`).
- **PR flow:** open PR → land via squash merge → delete the branch/worktree. See the `ship` skill for the mechanics.

## Multi-agent / concurrent session rules

- This repo is a `/backlog-remediate` participant: parallel initiative executors each work in their own `.worktrees/<initiative-id>` worktree on their own `remediation/<initiative-id>` branch, based on the same immutable `baseRef`.
- Executors MUST NOT edit shared files (`ai_docs/backlog.md`, `CHANGELOG.md`/`changelog.d/*`, `state.json`, `plan.md`, `plan/*.md`) — the orchestrator owns those in its reconcile step. See `../AGENTS.md` and the `backlog-remediate` skill for the full contract.
- Per `ai_docs/prompts/backlog-sweep-addenda.md` §parallel_safety, this repo's test suite is parallel-safe (per-test `mkdtempSync` fixtures, forked/process-isolated workers) — concurrent executors may run scoped tests without a CI lock.

## Doc update expectations

- Update `ai_docs/README.md` whenever an `ai_docs/` file is added, removed, or renamed — it is the routing index and must list every file.
- `ai_docs/architecture.md` §Code Map must gain a row for any new top-level `src/` domain.
- Keep `../AGENTS.md` §Validation runtime measured and current — see that table's own header for last-measured date.

## Backlog closure

- Close backlog rows in the same PR as the fix, or an immediate follow-up PR — never leave a shipped row open.
- Closing a row deletes its `ai_docs/items/<id>.md` detail file atomically — use `/close-backlog-rows` or `node ~/.claude/scripts/backlog.mjs close` (the only sanctioned writer; never hand-edit `ai_docs/backlog.md`).
- Implementation plans end with a final step: `backlog: sync ai_docs/backlog.md`.
- See `ai_docs/backlog.md` §Agent contract for the full row-writing/closing rules.

# Workflow
<!-- purpose: Session-start checklist, git workflow, multi-agent rules, doc-update and backlog-closure expectations. -->

## Session start checklist

Mirrors `../AGENTS.md` §Session Start (Required) — read these before doing work:

1. `ai_docs/design/2026-09-21-tsc-mcp-design.md` (binding design authority)
2. `ai_docs/backlog.md`

## Git workflow

- **Commit style:** Conventional Commits — `type(scope): description` (e.g. `fix(edit-store): bound staged previews`, `docs(agents): record diagnosticsDelta ownership`). Observed types: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`.
- **Branch naming:** use `codex/<topic>` for Codex work; use a separate owned worktree for each concurrent change.
- **Merge strategy:** squash (PRs land as one commit referencing the PR number, e.g. `7e8dd1f chore(backlog): seed backlog-sweep addenda for TSC-Backed-MCP (#2)`).
- **PR flow:** open PR → land via squash merge → delete the branch/worktree. See the `land` skill for the mechanics.

## Multi-agent / concurrent session rules

- Use a separate owned worktree for each concurrent change. Preserve other sessions' files and processes.
- Use `node ~/.claude/scripts/backlog.mjs` for backlog writes; do not rely on retired engine state or reconciliation steps.
- Route every local build and test through the shared machine-wide validation gate: entry point `just machine-validate` in `runtime.md` §Commands; gate costs in `../AGENTS.md` §Validation runtime.
- Do not run concurrent validation commands in the same checkout: full runs share `dist/` and version-matrix trees. Separate worktrees still share the machine-wide gate capacity.

## Doc update expectations

- Update `ai_docs/README.md` whenever an `ai_docs/` file is added, removed, or renamed — it is the routing index and must list every file.
- `ai_docs/architecture.md` §Code Map must gain a row for any new top-level `src/` domain.
- Keep `../AGENTS.md` §Validation runtime measured and current — see that table's own header for last-measured date.

## Backlog closure

- Close backlog rows in the same PR as the fix, or an immediate follow-up PR — never leave a shipped row open.
- Closing a row deletes its `ai_docs/items/<id>.md` detail file atomically — use `/close-backlog-rows` or `node ~/.claude/scripts/backlog.mjs close` (the only sanctioned writer; never hand-edit `ai_docs/backlog.md`).
- Implementation plans end with a final step: `backlog: sync ai_docs/backlog.md`.
- See `ai_docs/backlog.md` §Agent contract for the full row-writing/closing rules.

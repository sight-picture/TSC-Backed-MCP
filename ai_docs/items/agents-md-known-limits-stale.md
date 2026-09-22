# agents-md-known-limits-stale — AGENTS.md Known-limits line is stale after cross-project-refs-rename shipped

**row:** `agents-md-known-limits-stale` · **pri:** `Low` · **size:** `S`

## Anchors

- `AGENTS.md:104`

## Acceptance

- [ ] The Known-limits line no longer claims references/rename are answered by only the owning project
- [ ] Text reflects the shipped cross-project search plus the owner-only-`canRename` residual gap noted in `cross-project-refs-rename`'s stanza Risks

## Evidence

- `AGENTS.md:104` states "References/rename are answered by the ONE project that owns the file (the result names it); cross-project use in solution-style workspaces is not searched." PR #4 (`src/worker/handlers.ts`, `src/compiler/project.ts`) made this false for `find_references` and partially false for `rename_preview` — flagged by the cold `implementation-reviewer` on that PR, not fixed in Scope. — backlog-remediate plan 20260922T115026Z closeout

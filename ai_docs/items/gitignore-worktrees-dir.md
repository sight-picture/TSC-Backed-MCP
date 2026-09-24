# gitignore-worktrees-dir — Ignore the .worktrees/ directory

**row:** `gitignore-worktrees-dir` · **pri:** `Low` · **size:** `S`

## Anchors

- `.gitignore`

## Acceptance

- [ ] `.gitignore` ignores `.worktrees/`, so `git status` on the primary checkout stays clean while sweep/plan worktrees exist.

## Evidence

- HEAD `d072491`: `.gitignore` has no `.worktrees` entry; during backlog-remediate 20260924T150322Z the ship preflight reported `UNTRACKED_PATHS=.worktrees/plan-…/`, which breaks the sweep's `<clean-check>`. Worked around with a local `.git/info/exclude` line only.

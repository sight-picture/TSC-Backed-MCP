# post-merge-build-without-dependencies — Handle absent dependencies before post-merge rebuild

**row:** `post-merge-build-without-dependencies` · **pri:** `Low` · **size:** `S` · **verified:** `18003b6ae63eb1283034584a7753eef30b2c781d` · **deps:** `post-merge-build-validation-admission`

## Anchors

- `.githooks/post-merge`
- `test/post-merge-hook.test.ts`

## Acceptance

- [ ] A source merge in a new worktree without installed build dependencies leaves existing dist intact and gives accurate setup remediation; an installed worktree still rebuilds and reports real failures.
- [ ] A focused regression distinguishes the faulty old hook from the corrected behavior without weakening existing build-failure assertions.

## Evidence

- L1 / pre-existing / P2 / I5. Shared core.hooksPath activates post-merge in fresh plan-only worktrees. Merge origin/main into rem/junction-path attempted npm run build with no local dependencies; prebuild cleans dist then tsc is unavailable. Exact errors: "'tsc' is not recognized as an internal or external command" and "post-merge: npm run build FAILED (exit 1); dist/ may be stale or incomplete". Merge itself succeeded. Worker report junction-path B2 records failure; no false passing gate claim.

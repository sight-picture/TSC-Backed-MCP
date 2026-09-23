# no-ci-workflow — Run the documented gate in CI

**row:** `no-ci-workflow` · **pri:** `Medium` · **size:** `S`

## Anchors

- `.github/workflows`
- `ai_docs/prompts/backlog-sweep-addenda.md`

## Acceptance

- [ ] A GitHub Actions workflow runs the documented gate (`npm run typecheck && npm test`) on every pull request against `main`
- [ ] The workflow reports a required check, so tooling that waits on `gh pr checks --required` can land a PR

## Evidence

- `ls .github/workflows` at HEAD: the directory does not exist, and `gh run list` returns `[]` — nothing enforces the gate on a PR. The addenda declares `ci_equivalent: npm run typecheck && npm test` as "AGENTS.md's documented Validation runtime gate", but it runs only where an agent chooses to run it. Observed cost during backlog-remediate run 20260923T032216Z: `bsweep-state.mjs land-queue` could not be used at all, because it shells out to `gh pr checks <pr> --required --watch`, which exits non-zero with "no checks reported on the '<branch>' branch"; all 14 PRs had to be landed through the slower per-PR `integration-gate` + `land` route instead.

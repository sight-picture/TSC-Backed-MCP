# sweep-addenda-stale-facts — Refresh stale facts in the sweep addenda

**row:** `sweep-addenda-stale-facts` · **pri:** `Low` · **size:** `S`

## Anchors

- `ai_docs/prompts/backlog-sweep-addenda.md`

## Acceptance

- [ ] The addenda's stated file sizes, `changelogConvention` note and `hotspot_files` rationale match the repository at HEAD

## Evidence

- Three statements drifted, all verified at HEAD during backlog-remediate run 20260923T032216Z: the `hotspot_files` rationale cites `src/host/edit-store.ts` at 261 LOC and `test/edit-store.test.ts` at 546 (live: 313 and 635 before this run's changes, larger after); the `changelogConvention` section says "No `CHANGELOG.md` or `changelog.d/` exists yet; the first landed initiative creates `CHANGELOG.md` directly", but `CHANGELOG.md` has existed since plan 20260922T115026Z. The `hotspot_files: []` conclusion still holds on the live numbers — only the cited figures and the changelog claim are wrong.

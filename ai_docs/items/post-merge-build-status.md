# post-merge-build-status — Report failed automatic rebuilds as failures

**row:** `post-merge-build-status` · **pri:** `Low` · **size:** `S`

## Anchors

- `.githooks/post-merge`

## Acceptance

- [ ] When the documented automatic build fails, the hook exposes a nonzero status and the existing failure diagnostic or a more precise diagnostic about the unsuccessful rebuild; it never reports successful rebuild completion.
- [ ] Verify successful builds and no-build-input changes remain successful, and a deliberately failing build command is distinguishable without retrying it. Git may already have completed the merge; do not claim a post-merge hook can undo it.

## Evidence

- L1 / pre-existing / P2 / I5. A failed automatic rebuild after a build-input merge still returns zero to direct hook-status consumers. Build output may be stale, missing or incomplete depending on the failure point: package.json runs scripts/clean-dist.mjs before compilation. `.githooks/post-merge:8-10` runs `npm run build --silent || echo ...` then unconditional `exit 0`. The hook prints a failure warning, so failure is not silent. Source call path establishes status loss; no failing real build was observed in this session, and Git merge completion is not controlled by post-merge hook status.
- Observed while recovering PR #168 on 2026-12-10. The actual automatic build completed without a failure warning; this row records the error path, not a claim that that run failed.

# test-scratch-leak-trigger — Find why one loaded run leaked 8 scratch dirs without afterEach

**row:** `test-scratch-leak-trigger` · **pri:** `Low` · **size:** `S`

## Anchors

- `test/setup/global-build.ts`

## Acceptance

- [ ] The mechanism that skipped `afterEach` cleanup in 8 concurrent test files is identified from a captured log, or the row is closed as not-recurring after the evidence hook has seen ≥10 loaded runs with zero leaks.
- [ ] If identified, fixed at the cause (not only purged by setup).

## Evidence

- 2026-09-24 22:47 full run in a worktree on a host at 100% CPU (~64 node.exe from other sessions): 7 `test/fixtures/.tmp-*` dirs (broken, owner, lru, rf, rn, rss, rt) + 1 `test/matrix/ts-5.9.3/.tmp-*` (versions rename test) left fully intact within ~27 s, i.e. `rmSync` never ran.
- Ruled out: vitest skips `afterEach` on test/hook timeout (probe: it runs); mcp-e2e hard-crash kill (scoped by parent PID + command line); synthetic 24-core CPU load (full run green, 0 leaks); 3 later loaded runs with timeouts leaked nothing.
- Log of the leaking run was not captured (output piped through `tail -8`).
- Mitigation shipped: `purgeStaleScratch()` in global setup purges prior-run leaks, so the no-stray check no longer fails every later run, and warns `[global-setup] purged N scratch dir(s)` with the paths. On that warning, keep the PREVIOUS run's full log (never pipe gate output through `tail`) and check it for a fork crash / `Worker exited unexpectedly` / EBUSY.

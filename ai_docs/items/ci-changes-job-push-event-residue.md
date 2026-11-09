# ci-changes-job-push-event-residue — Simplify the `changes` classify step to the pull_request range

**row:** `ci-changes-job-push-event-residue` · **pri:** `Low` · **size:** `S` · **verified:** `9955e39adab6bfb1a4611dbe06dcaa4b360007d0`

## Anchors

- `.github/workflows/ci.yml:36-50` (`changes` job, `classify` step)
- `.github/workflows/ci.yml:19` (`concurrency.cancel-in-progress`)

## Acceptance

- [ ] The `classify` step reads the range from `github.event.pull_request.base.sha`/`head.sha` only, with an explicit `workflow_dispatch` fallback that sets `code=true` on purpose (not by a failing `git diff`).
- [ ] `PUSH_BEFORE` / `PUSH_AFTER` env entries and the push-event `else` branch are gone; the job comment no longer mentions push ranges.
- [ ] `concurrency.cancel-in-progress` states its intent for the two remaining events (cancel PR runs, keep dispatch runs) or is simplified.
- [ ] A PR run and a `workflow_dispatch` run against `main` both reach `gate` green.

## Evidence

- PR #135 (2026-11-09) removed the `push: branches: [main]` trigger and added `workflow_dispatch:`. `.github/workflows/ci.yml:40-41` still exports `PUSH_BEFORE: ${{ github.event.before }}` / `PUSH_AFTER: ${{ github.sha }}` and `.github/workflows/ci.yml:43` still branches `else base=$PUSH_BEFORE; head=$PUSH_AFTER`. No push event reaches the workflow any more; on `workflow_dispatch`, `github.event.before` is empty, so `git diff "...HEAD"` fails and the fail-safe sets `code=true`. Behaviour is correct (full matrix) but the branch, its names and the comment are stale.

## Context

Reported, not fixed, in the PR #135 subagent report: that brief forbade changing jobs or steps beyond the trigger block. Residue of a removed event path; the correct fix is an explicit dispatch fallback, not a comment.

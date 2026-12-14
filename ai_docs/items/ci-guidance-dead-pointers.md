# ci-guidance-dead-pointers — Fix broken CI guidance references

**row:** `ci-guidance-dead-pointers` · **pri:** `Low` · **size:** `S`

## Anchors

- `ai_docs/workflow.md:22`
- `ai_docs/backlog.md`

## Acceptance

- [ ] Route the workflow's local validation reference and the backlog's merge-gate reference to existing authoritative sections.
- [ ] Verify both file paths and heading anchors against the current checkout.

## Evidence

- Pre-existing, L0, P2, I5. An agent following the shared validation heading or merge-gate reference reaches a missing heading or file and cannot look up the named procedure.
- Independent review verified the actual AGENTS headings and the missing `CI_POLICY.md`. The repository runtime guide documents the CI pipeline and the shared validation entry point.

## Notes

2026-12-14: PR #186 repointed workflow.md and the sweep addenda. Attempt on the Refs footer: preamble-replace returned "expected exactly one preamble match, found 0" (exit 5) on a scratch copy; no other subcommand reaches it.

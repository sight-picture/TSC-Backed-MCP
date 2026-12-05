# ci-guidance-dead-pointers — Fix broken CI guidance references

**row:** `ci-guidance-dead-pointers` · **pri:** `Low` · **size:** `S` · **verified:** `5b20738ed9f1514ec936f1966d773676682dd0ab`

## Anchors

- `ai_docs/workflow.md:22`
- `ai_docs/backlog.md`

## Acceptance

- [ ] Route the workflow's local validation reference and the backlog's merge-gate reference to existing authoritative sections.
- [ ] Verify both file paths and heading anchors against the current checkout.

## Evidence

- Pre-existing, L0, P2, I5. An agent following the shared validation heading or merge-gate reference reaches a missing heading or file and cannot look up the named procedure.
- Independent review verified the actual AGENTS headings and the missing `CI_POLICY.md`. The repository runtime guide documents the CI pipeline and the shared validation entry point.

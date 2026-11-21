# docs-only-gate-guidance — Correct stale docs-only gate guidance

**row:** `docs-only-gate-guidance` · **pri:** `Medium` · **size:** `S` · **verified:** `d2a894b9926f129e333243d1a231db1c9a4b07b5`

## Anchors

- `AGENTS.md:110`

## Acceptance

- [ ] Verify the docs-only branch in .github/workflows/ci.yml and ai_docs/runtime.md against current code.
- [ ] State that documentation-only changes skip the test matrix while the required gate still runs. Preserve the guard against production/tests reading documentation.
- [ ] Check current agent-facing guidance for the same incorrect gate-skip claim.

## Evidence

- Repo-search pilot on 2026-11-21 returned AGENTS.md saying CI skips the gate job for docs-only changes. Current workflow gate uses if: always() and explicitly succeeds after a proven docs-only classification. runtime.md agrees with the workflow. HEAD d2a894b9926f129e333243d1a231db1c9a4b07b5.

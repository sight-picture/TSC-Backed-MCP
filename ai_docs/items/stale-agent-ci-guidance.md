# stale-agent-ci-guidance — Correct current CI absence claims

**row:** `stale-agent-ci-guidance` · **pri:** `Low` · **size:** `S` · **verified:** `18003b6ae63eb1283034584a7753eef30b2c781d`

## Anchors

- `.ai-doc-audit.md`

## Acceptance

- [ ] Both current no-CI claims point to the existing CI workflow and runtime guidance, while genuinely absent CI_POLICY.md and Copilot instructions remain accurately described.

## Evidence

- L0 / pre-existing / P2 / I5. .ai-doc-audit.md:37 and :75 say no pipeline/workflows exist, misleading CI decisions; .github/workflows/ci.yml currently defines changes, Windows/Ubuntu test and required gate.
- Decomposed from stale-agent-docs after cold row-shape review on 2026-12-16; one independently verifiable correction per row.

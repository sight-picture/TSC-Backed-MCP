# stale-agent-changelog-helper — Replace retired changelog helper guidance

**row:** `stale-agent-changelog-helper` · **pri:** `Low` · **size:** `S` · **verified:** `18003b6ae63eb1283034584a7753eef30b2c781d`

## Anchors

- `ai_docs/prompts/backlog-sweep-addenda.md`

## Acceptance

- [ ] The changelog instructions no longer invoke absent bsweep-state.mjs; they use the existing Unreleased convention and do not invent a helper.

## Evidence

- L0 / pre-existing / P2 / I5. Following ai_docs/prompts/backlog-sweep-addenda.md:114 invokes the absent global bsweep-state.mjs, so changelog handling fails. Test-Path confirmed absence this session; CHANGELOG.md has Unreleased and changelog.d is absent.
- Decomposed from stale-agent-docs after cold row-shape review on 2026-12-16; one independently verifiable correction per row.

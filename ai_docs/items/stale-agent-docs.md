# stale-agent-docs — Correct semantic MCP routing guidance

**row:** `stale-agent-docs` · **pri:** `Low` · **size:** `S` · **deps:** `stale-agent-changelog-helper,stale-agent-ci-guidance`

## Anchors

- `ai_docs/prompts/backlog-sweep-addenda.md`

## Acceptance

- [ ] The addenda no longer claims no semantic MCP applies or an empty preferred tool list; it requires deferred discovery/live probe and prefers live TypeScript tools for supported workspaces, with an explicit unsupported-TS7 fallback.

## Evidence

- L0 / pre-existing / P2 / I5. Addenda:47/:50 currently bypass available semantic tooling. This session verified the supplied TypeScript server heartbeat; repo .mcp.json is absent, and root TypeScript ^7.0.2 is outside its >=5.6 <7 range. Keep declared, supplied and verified-live states distinct.
- Cold row-shape review 2026-12-16 split retired-helper and CI-absence corrections into stale-agent-changelog-helper and stale-agent-ci-guidance; retain this original shape and depend on companions before closeout.

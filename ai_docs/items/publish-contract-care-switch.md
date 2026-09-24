# publish-contract-care-switch — Switch to contract-care at first publish

**row:** `publish-contract-care-switch` · **pri:** `Low` · **size:** `S` · **deps:** `publish-plugin-packaging`

## Anchors

- `AGENTS.md`
- `ai_docs/design/2026-09-21-tsc-mcp-design.md`

## Acceptance

- [ ] At first publish, `AGENTS.md` records that the repo is in contract-care mode (breaking changes to the tool surface need an ADR and a migration note), mirroring Roslyn-Backed-MCP.
- [ ] The operator updates the public-repo set in `~/.claude/CLAUDE.md` Directive #4 (operator-run: global tooling, not this repo).

## Evidence

- HEAD `532d9cb`: repo is private and treated as "breaking changes OK" per `~/.claude/CLAUDE.md` Directive #4; publication is the only trigger for contract-care. Operator decision 2026-09-24: publish like Roslyn-Backed-MCP after internal testing. Depends on `publish-plugin-packaging`.

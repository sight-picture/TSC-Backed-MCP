# mcp-sdk-oauth-advisory - MCP SDK OAuth advisory

**row:** `mcp-sdk-oauth-advisory` · **pri:** `High` · **size:** `M`

## Anchors

- `package.json`
- `package-lock.json`
- `test/mcp-e2e.test.ts`

## Acceptance

- [ ] Resolve GHSA-6qxp-vccf-f47h: remove vulnerable @modelcontextprotocol/sdk 1.30.0; use the upstream fix at 1.31.0 or later through the owning dependency.
- [ ] Keep a reproducible lock and run typecheck plus the full test matrix.
- [ ] npm audit no longer reports this advisory; do not suppress findings.

## Evidence

- npm ci and npm audit on 2026-10-20 report this advisory. Parsed lock content matches origin/main before this wrapper change.
- https://github.com/advisories/GHSA-6qxp-vccf-f47h

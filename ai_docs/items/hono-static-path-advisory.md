# hono-static-path-advisory - Hono static path advisory

**row:** `hono-static-path-advisory` · **pri:** `Medium` · **size:** `M`

## Anchors

- `package.json`
- `package-lock.json`
- `test/mcp-e2e.test.ts`

## Acceptance

- [ ] Resolve GHSA-5r4p-p66f-jhc7: remove vulnerable hono 4.13.8; use the upstream fix at 4.13.11 or later through the owning dependency.
- [ ] Keep a reproducible lock and run typecheck plus the full test matrix.
- [ ] npm audit no longer reports this advisory; do not suppress findings.

## Evidence

- npm ci and npm audit on 2026-10-20 report this advisory. Parsed lock content matches origin/main before this wrapper change.
- https://github.com/advisories/GHSA-5r4p-p66f-jhc7

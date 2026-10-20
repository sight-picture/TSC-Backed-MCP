# source-map-offset-advisory - Source map offset advisory

**row:** `source-map-offset-advisory` · **pri:** `High` · **size:** `M`

## Anchors

- `package.json`
- `package-lock.json`
- `test/build-clean.test.ts`

## Acceptance

- [ ] Resolve GHSA-68fv-2mgg-jv7q: remove vulnerable source-map-js 1.2.1; use the upstream fix at 1.2.2 or later through the owning dependency.
- [ ] Keep a reproducible lock and run typecheck plus the full test matrix.
- [ ] npm audit no longer reports this advisory; do not suppress findings.

## Evidence

- npm ci and npm audit on 2026-10-20 report this advisory. Parsed lock content matches origin/main before this wrapper change.
- https://github.com/advisories/GHSA-68fv-2mgg-jv7q

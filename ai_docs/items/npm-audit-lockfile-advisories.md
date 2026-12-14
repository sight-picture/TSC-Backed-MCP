# npm-audit-lockfile-advisories — Refresh the lockfile for current npm advisories

**row:** `npm-audit-lockfile-advisories` · **pri:** `Medium` · **size:** `S` · **verified:** `fc5f8cd8e007abfa24db7e06fd1d05095f2590cd`

## Anchors

- `package-lock.json`

## Acceptance

- [ ] `npm audit` reports no advisory with an available fix, and the gates pass.

## Evidence

- Pre-existing, I5, P2. 8 advisories (1 critical cross-spawn 7.0.6, 2 high body-parser and vite), 5 in the production tree, all transitive with a fix available. No server path demonstrated: the flagged code is SDK client stdio or HTTP transport and the server is stdio. The package is not on npm (404) and consumers resolve ranges fresh.

## Notes

2026-12-14: GitHub Dependabot shows 18 open alerts on the same packages (1 critical cross-spawn, runtime scope).

2026-12-14: Dependabot security updates are now enabled; PRs #193-#199 were open against these advisories.

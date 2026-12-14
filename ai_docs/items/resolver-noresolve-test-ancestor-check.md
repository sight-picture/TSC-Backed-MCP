# resolver-noresolve-test-ancestor-check — Make the unresolvable-typescript test ignore unrelated node_modules

**row:** `resolver-noresolve-test-ancestor-check` · **pri:** `Medium` · **size:** `S` · **verified:** `fc5f8cd8e007abfa24db7e06fd1d05095f2590cd`

## Anchors

- `test/resolve-typescript.test.ts`

## Acceptance

- [ ] The ancestor guard fails only when an ancestor could actually resolve `typescript`, not on any `node_modules` directory.
- [ ] The test still asserts TsResolutionError and its chain.

## Evidence

- Pre-existing, I4, P1. On this host `D:/node_modules` holds only Vite caches, so the full local suite is red on every checkout on D:. Red on base 91fd1d9 (1 failed, 8 passed). Hosted CI is unaffected.

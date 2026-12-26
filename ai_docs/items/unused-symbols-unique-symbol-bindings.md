# unused-symbols-unique-symbol-bindings — Preserve unique-symbol binding dependencies

**row:** `unused-symbols-unique-symbol-bindings` · **pri:** `Medium` · **size:** `S` · **verified:** `8fdcdc617ba6f2a30e9223de4744d5de82743a34`

## Anchors

- `src/compiler/project.ts`
- `test/matrix/versions.test.ts`

## Acceptance

- [ ] Resolve computed unique-symbol keys in object binding patterns and literal initializers using the same identity. Preserve each binding's dependencies independently.
- [ ] Extend the existing public-root fixture with a reached unique-key binding and an unused peer. Assert that usedDep stays reachable and peerDep remains a candidate on all supported compilers.

## Evidence

- L1, pre-existing, P1, I5. A public binding `export const { [k]: used, peer } = { [k]: () => usedDep(), peer: () => peerDep() }` with `k` a unique symbol can leave the used dependency reported as unused.
- At 8fdcdc6, `src/compiler/project.ts:1225–1245` stores only string keys. The unmatched initializer falls under the destructuring owner at lines 1261–1275. The public binding does not reach that owner. Existing test at `test/matrix/versions.test.ts:1393–1422` uses a plain key.

## Context

Test reference planning. Use the existing reachability graph, preserving public entry roots and unrelated sibling exports.

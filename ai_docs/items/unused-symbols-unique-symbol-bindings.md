# unused-symbols-unique-symbol-bindings — Preserve unique-symbol binding dependencies

**row:** `unused-symbols-unique-symbol-bindings` · **pri:** `Medium` · **size:** `S`

## Anchors

- `src/compiler/project.ts`
- `test/matrix/versions.test.ts`

## Acceptance

- [ ] Resolve computed unique-symbol keys in object binding patterns and literal initializers using the same identity. Preserve each binding's dependencies independently.
- [ ] Extend the existing public-root fixture with a reached unique-key binding and an unused peer. Run the inverse with only peer reached. Assert that the dependency of the reached binding stays reachable and the other dependency remains a candidate on all supported compilers.

## Evidence

- L1, pre-existing, P1, I5. In effects.ts, the binding `export const { [k]: used, peer } = { [k]: () => usedDep(), peer: () => peerDep() }` with `k` a unique symbol can hide an unused dependency. With main.ts importing and calling only peer, usedDep should appear as unused alongside used. The project adapter and reachability graph at 649e44f reported used but omitted usedDep on TS 5.6.3, 5.9.3 and 6.0.3 without diagnostics. Calling only used correctly left peerDep unused.
- At 8fdcdc6, `src/compiler/project.ts:1225–1245` stores only string keys. The unmatched initializer falls under the destructuring owner at lines 1261–1275. Every binding reaches that owner through owner.edges.add(context) at lines 1300–1302. A reached peer therefore activates the deferred initializer of the unused unique-key binding. Existing test at `test/matrix/versions.test.ts:1393–1422` uses a plain key.

## Context

Test reference planning. Use the existing reachability graph, preserving public entry roots and unrelated sibling exports.

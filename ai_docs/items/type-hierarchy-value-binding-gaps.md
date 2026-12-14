# type-hierarchy-value-binding-gaps — Report supertypes and subtypes of class values

**row:** `type-hierarchy-value-binding-gaps` · **pri:** `Medium` · **size:** `M` · **verified:** `627270d15d43ec5bb24f3e044aed8d5cc776f976`

## Anchors

- `src/worker/handlers/hierarchy.ts`
- `test/type-hierarchy.test.ts`

## Acceptance

- [ ] A class expression bound to a value (including an exported `const K = class extends Base {}`) reports its supertype and appears in Base subtypes.
- [ ] Querying a class node does not list the class as its own subtype.
- [ ] An `import { Base }` line is not listed as a subtype.
- [ ] An anonymous default class in the base file is listed as a subtype.

## Evidence

- Pre-existing, I5, P2, L1-L3. roots comes only from class or interface declarations of the symbol. Probed by the PR #203 implementer and reviewer; the same answers on main before that PR.

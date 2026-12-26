# cohesion-unique-symbol-fields — Resolve unique-symbol fields in class cohesion

**row:** `cohesion-unique-symbol-fields` · **pri:** `Medium` · **size:** `S`

## Anchors

- `src/compiler/project.ts`
- `test/matrix/versions.test.ts`

## Acceptance

- [ ] Count a shared unique-symbol instance field across direct access, binding and assignment, including nested patterns. Preserve distinct symbol identity, union-arm checks and exclusion of type-only access.
- [ ] Verify exact pairs on all supported compilers, with different keys and non-instance members as negatives.

## Evidence

- L1, pre-existing, P1, I5. A class with `const k = Symbol(); class C { [k] = 1; a(){return this[k]} b(){const {[k]: v}=this; return v} }` has one shared field and should score 1/1.
- At 8fdcdc6, `src/compiler/project.ts:651–663` drops unique-symbol keys, skipping member projection at lines 855–856 and 880–886. The checker identifies the same field in both methods. Reuse escaped symbol identity as at lines 737–761.

## Context

Test reference planning. Current cohesion matrix cases near `test/matrix/versions.test.ts:1514` cover the surrounding contract. Keep this fix scoped to instance-field identity.

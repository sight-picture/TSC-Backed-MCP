# type-hierarchy-subs-quoted-names — Keep quoted and computed implementations in type_hierarchy subs

**row:** `type-hierarchy-subs-quoted-names` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/worker/handlers/hierarchy.ts`
- `test/navigation-tools.test.ts`

## Acceptance

- [ ] Subtype hits declared with a quoted, numeric or computed name are kept; expression hits stay excluded.
- [ ] The predicate is shared with find_implementations (no second copy).

## Evidence

- HEAD `src/worker/handlers/hierarchy.ts:110`: `if (isIdentifierText(hit.text)) subHits.push(hit);`. find_implementations replaced the same filter in #108 (reviewer sketch, find-implementations-non-identifier-names).

# find-implementations-non-identifier-names — find-implementations-non-identifier-names

**row:** `find-implementations-non-identifier-names` · **pri:** `Low` · **size:** `M`

# find-implementations-non-identifier-names — Keep quoted and computed member implementations

## Anchors

- `src/worker/handlers/navigation.ts`
- `src/core/position.ts`

## Acceptance

- [ ] Implementations declared with a quoted or computed name are returned.
- [ ] The `[new Base()]`-style expression hits stay excluded; a test covers both.

## Evidence

- Code review of S1 Task 10: `keep: (_span, hit) => isIdentifierText(hit.text)`. — cold code review of S1 Tasks 1-22 (2026-09-23).

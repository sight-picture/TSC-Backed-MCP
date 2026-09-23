# locate-relativizer-followups — locate-relativizer-followups

**row:** `locate-relativizer-followups` · **pri:** `Low` · **size:** `M`

# locate-relativizer-followups — Fix locate and relativizer edge cases

## Anchors

- `src/tools/shape.ts`
- `src/worker/context.ts`
- `src/worker/handlers/navigation.ts`
- `test/helpers/at.ts`

## Acceptance

- [ ] A junction/symlink workspace root yields correct relative paths.
- [ ] The `src` trim is surrogate-safe and an explicit `line`+`position` conflict is rejected.
- [ ] documentSymbols does not silently skip a child without a source file; `at()` matches whole tokens.

## Evidence

- Code review of S1 Tasks 6-9. — cold code review of S1 Tasks 1-22 (2026-09-23).

# tsconfig-graph-cycle-coverage — Cover tsconfig reference cycles and use a Set for onPath

**row:** `tsconfig-graph-cycle-coverage` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/core/tsconfig-graph.ts`
- `test/tsconfig-graph.test.ts`

## Acceptance

- [ ] Self, mutual and long (3+ hop) reference cycles each have a test asserting `TsconfigCycleError` with the correct ordered cycle path
- [ ] `onPath` membership is tested via a `Set` keyed by `pathKey` instead of a linear `findIndex` scan, with the reported cycle path still in traversal order

## Evidence

- `onPath` is a `string[]` rescanned with `findIndex` at every node (`src/core/tsconfig-graph.ts:26,31`), making cycle detection O(n^2) in graph depth; `TsconfigCycleError` (`src/core/tsconfig-graph.ts:6-9`) is thrown at `src/core/tsconfig-graph.ts:32` but `test/tsconfig-graph.test.ts` exercises no self/mutual/long cycle case. Split from `graph-and-ownership-hardening` (whole-branch review 2026-09-21).

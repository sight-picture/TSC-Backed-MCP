# get-syntax-tree-followups — get-syntax-tree-followups

**row:** `get-syntax-tree-followups` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/worker/handlers/structure.ts`

## Acceptance

- [ ] Each of the four behaviors is fixed or explicitly documented, with a test.

## Evidence

- Code review of S1 Task 18: `emit` uses `n.getStart(sf)` for the root and recurses depth-first under one shared `count`. — cold code review of S1 Tasks 1-22 (2026-09-23).
Field test 2026-09-24: reproduced on real files — TradeWise src/lib/api/schemas.ts root SourceFile reports line 24 and src/lib/analysis/caveats.ts line 31 (leading header comments skipped).

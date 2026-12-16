# diagnostic-owner-description — State first-in-graph-order diagnostic ownership

**row:** `diagnostic-owner-description` · **pri:** `Low` · **size:** `S` · **verified:** `e04dc0bcb3e9b005c18ca02238d73d3b06c56135`

## Anchors

- `src/tools/project-diagnostics.ts`
- `test/structural/read-surface.test.ts`

## Acceptance

- [ ] Project parameter description explicitly states first in graph order for multiply-listed file ownership.
- [ ] Extend existing structural coverage for wording and preserve all description/tools-list byte ceilings.

## Evidence

Reach L0; origin pre-existing; severity P1 unmet original documentation requirement; route I5 selected. Project input description says a multiply-listed file belongs to first without naming order; S1 D1 and ownerMap settle first in graph order. Runtime ownership behavior already correct.

## Notes

First ready independently correct slice. No new behavior/API/input/dependency/module. Session-tier planning/review; lower-tier implementation only if existing workflow cold review confirms all S gate clauses. No bulk proposed.

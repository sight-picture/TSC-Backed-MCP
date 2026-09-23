# type-hierarchy-followups — type-hierarchy-followups

**row:** `type-hierarchy-followups` · **pri:** `Low` · **size:** `M`

# type-hierarchy-followups — Tidy type_hierarchy and cover its edges

## Anchors

- `src/worker/handlers/hierarchy.ts`
- `src/tools/shape.ts`

## Acceptance

- [ ] A non-type target answers with an explicit error or empty answer, decided and tested.
- [ ] `SuperRef` is defined in the pure results module, not imported from the worker; the collect/skipSelf logic is shared with the query helpers.
- [ ] Tests cover cap truncation, multi-project subs and an external base.

## Evidence

- Code review of S1 Task 12. — cold code review of S1 Tasks 1-22 (2026-09-23).

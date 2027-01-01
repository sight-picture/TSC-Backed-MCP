# catalog-s4-operation-transaction

**row:** `catalog-s4-operation-transaction` · **pri:** `Medium` · **size:** `L`

## Anchors

- `ai_docs/plans/2026-12-16-s4-file-operations.md`
- `ai_docs/design/2026-09-21-tsc-mcp-design.md`
- `src/tools/catalog.ts`
- `src/core/types.ts`
- `src/host/edit-store.ts`
- `src/host/file-writer.ts`
- `src/host/undo-store.ts`

## Acceptance

- Operation-aware preview/store/undo/FileWriter transaction and chosen persistence migration; failure at each operation boundary restores exact tree and restart undo honors drift. core/types.ts:13–22; host/edit-store.ts; host/file-writer.ts; host/undo-store.ts

## Evidence

At d9e7dec7e7c926fb67bbf750bda553ae353f7ce1, src/tools/catalog.ts:22–47 registers the existing 24 descriptors; the proposed mechanisms are absent. Parent/S1 catalog and source seams substantiate this feature proposal, not a current failing-test claim.

## Context

Operation-aware preview/store/undo/FileWriter transaction and chosen persistence migration; failure at each operation boundary restores exact tree and restart undo honors drift. core/types.ts:13–22; host/edit-store.ts; host/file-writer.ts; host/undo-store.ts

Reach L0; origin pre-existing omission; impact P1 against catalog objective; proposed Medium feature priority. Operator approved the linked plan on 2026-12-26. Re-derive scope and mechanisms before cold implementation planning.

## Notes

2027-01-01 operator decision: Hold S4 and keep existing text-only undo. Before implementation, review authorization for replaying create, move and delete after restart. The approved v2 format alone does not establish replay authority. See src/host/undo-store.ts:40-54 and the S4 transaction plan. Dependent move and caller edits stay on hold.

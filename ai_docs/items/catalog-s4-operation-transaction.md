# catalog-s4-operation-transaction — BLOCKED: operator contract approval pending

**row:** `catalog-s4-operation-transaction` · **pri:** `Medium` · **size:** `L` · **verified:** `2e6d392a3971c034d2baa899d2e875d742629f5f` · **deps:** `catalog-s4-contract-decision`

## Anchors

- ai_docs/plans/2026-12-16-s4-file-operations.md
- ai_docs/design/2026-09-21-tsc-mcp-design.md
- src/tools/catalog.ts
- src/core/types.ts
- src/host/edit-store.ts
- src/host/file-writer.ts
- src/host/undo-store.ts

## Acceptance

- Operation-aware preview/store/undo/FileWriter transaction and chosen persistence migration; failure at each operation boundary restores exact tree and restart undo honors drift. core/types.ts:13–22; host/edit-store.ts; host/file-writer.ts; host/undo-store.ts

## Evidence

At d9e7dec7e7c926fb67bbf750bda553ae353f7ce1, src/tools/catalog.ts:22–47 registers the existing 24 descriptors; the proposed mechanisms are absent. Parent/S1 catalog and source seams substantiate this feature proposal, not a current failing-test claim.

## Context

Operation-aware preview/store/undo/FileWriter transaction and chosen persistence migration; failure at each operation boundary restores exact tree and restart undo honors drift. core/types.ts:13–22; host/edit-store.ts; host/file-writer.ts; host/undo-store.ts

Reach L0; origin pre-existing omission; impact P1 against catalog objective; proposed Medium feature priority. Public/API/tools-list/dependency/undo decisions remain unapproved. Dependencies: catalog-s4-contract-decision. Re-derive provisional L scope and distinct mechanisms before cold implementation planning. New public contracts need operator approval. S3 action output requiring file operations also depends on catalog-s4-operation-transaction before shipment; no silent truncation.

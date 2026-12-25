# catalog-s2-module-graph — BLOCKED: operator contract approval pending

**row:** `catalog-s2-module-graph` · **pri:** `Medium` · **size:** `L` · **verified:** `2e6d392a3971c034d2baa899d2e875d742629f5f` · **deps:** `catalog-s2-contract-decision`

## Anchors

- ai_docs/plans/2026-12-16-s2-analysis-catalog.md
- ai_docs/design/2026-09-21-tsc-mcp-design.md
- src/tools/catalog.ts
- src/compiler/project.ts
- src/worker/context.ts

## Acceptance

- Compiler-neutral module facts plus project_graph/module_dependencies; exact edges and project attribution on solution/broken-sibling fixtures. Parent:174; compiler/project.ts; core/tsconfig-graph.ts. Creates the shared facts seam; future plan must justify production-file spread

## Evidence

At d9e7dec7e7c926fb67bbf750bda553ae353f7ce1, src/tools/catalog.ts:22–47 registers the existing 24 descriptors; the proposed mechanisms are absent. Parent/S1 catalog and source seams substantiate this feature proposal, not a current failing-test claim.

## Context

Compiler-neutral module facts plus project_graph/module_dependencies; exact edges and project attribution on solution/broken-sibling fixtures. Parent:174; compiler/project.ts; core/tsconfig-graph.ts. Creates the shared facts seam; future plan must justify production-file spread

Reach L0; origin pre-existing omission; impact P1 against catalog objective; proposed Medium feature priority. Public/API/tools-list/dependency/undo decisions remain unapproved. Dependencies: catalog-s2-contract-decision. Re-derive provisional L scope and distinct mechanisms before cold implementation planning. New public contracts need operator approval. S3 action output requiring file operations also depends on catalog-s4-operation-transaction before shipment; no silent truncation.

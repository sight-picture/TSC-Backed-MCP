# catalog-s2-semantic-grep — BLOCKED: operator contract approval pending

**row:** `catalog-s2-semantic-grep` · **pri:** `Medium` · **size:** `L` · **verified:** `2e6d392a3971c034d2baa899d2e875d742629f5f` · **deps:** `catalog-s2-contract-decision`

## Anchors

- ai_docs/plans/2026-12-16-s2-analysis-catalog.md
- ai_docs/design/2026-09-21-tsc-mcp-design.md
- src/tools/catalog.ts
- src/compiler/project.ts
- src/worker/context.ts

## Acceptance

- semantic_grep with real enforceable execution bound and compiler-based excluded ranges; comments/literals excluded, expression hits retained, adversarial regex cannot hang host. S1 Out of scope/deferred and review record

## Evidence

At d9e7dec7e7c926fb67bbf750bda553ae353f7ce1, src/tools/catalog.ts:22–47 registers the existing 24 descriptors; the proposed mechanisms are absent. Parent/S1 catalog and source seams substantiate this feature proposal, not a current failing-test claim.

## Context

semantic_grep with real enforceable execution bound and compiler-based excluded ranges; comments/literals excluded, expression hits retained, adversarial regex cannot hang host. S1 Out of scope/deferred and review record

Reach L0; origin pre-existing omission; impact P1 against catalog objective; proposed Medium feature priority. Public/API/tools-list/dependency/undo decisions remain unapproved. Dependencies: catalog-s2-contract-decision. Re-derive provisional L scope and distinct mechanisms before cold implementation planning. New public contracts need operator approval. S3 action output requiring file operations also depends on catalog-s4-operation-transaction before shipment; no silent truncation.

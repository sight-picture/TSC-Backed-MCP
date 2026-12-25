# catalog-s2-contract-decision — BLOCKED: operator decision required

**row:** `catalog-s2-contract-decision` · **pri:** `Medium` · **size:** `S`

## Anchors

- ai_docs/plans/2026-12-16-s2-analysis-catalog.md
- ai_docs/design/2026-09-21-tsc-mcp-design.md

## Acceptance

- A decision record explicitly answers per-tool contract questions, any ratchet/dependency choice and regex bound; undecided items remain blocked. Anchors: parent design:174–184; S1 conventions and budget section

## Evidence

At d9e7dec7e7c926fb67bbf750bda553ae353f7ce1, src/tools/catalog.ts:22–47 registers the existing 24 descriptors; the proposed mechanisms are absent. Parent/S1 catalog and source seams substantiate this feature proposal, not a current failing-test claim.

## Context

BLOCKED: operator public read contracts and tools/list budget — record S2 result/input semantics, formulas, layer-rule compatibility and budget decisions

Reach L0; origin pre-existing omission; impact P1 against catalog objective; proposed Medium feature priority. Public/API/tools-list/dependency/undo decisions remain unapproved. Operator decision required before dependent implementation.

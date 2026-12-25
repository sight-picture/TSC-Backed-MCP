# catalog-s4-contract-decision — BLOCKED: operator decision required

**row:** `catalog-s4-contract-decision` · **pri:** `Medium` · **size:** `S`

## Anchors

- ai_docs/plans/2026-12-16-s4-file-operations.md
- ai_docs/design/2026-09-21-tsc-mcp-design.md

## Acceptance

- Decision record names persisted-format compatibility/migration, collision/case policy and caller range addressing. ADR/migration note only if approved behavior is breaking. Anchors: core/types.ts:13–22, parent design:209–255

## Evidence

At d9e7dec7e7c926fb67bbf750bda553ae353f7ce1, src/tools/catalog.ts:22–47 registers the existing 24 descriptors; the proposed mechanisms are absent. Parent/S1 catalog and source seams substantiate this feature proposal, not a current failing-test claim.

## Context

BLOCKED: operator file-operation contracts and persisted undo migration — record API, absence/existence preconditions and migration choice

Reach L0; origin pre-existing omission; impact P1 against catalog objective; proposed Medium feature priority. Public/API/tools-list/dependency/undo decisions remain unapproved. Operator decision required before dependent implementation.

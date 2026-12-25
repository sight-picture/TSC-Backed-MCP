# catalog-s3-contract-decision — BLOCKED: operator decision required

**row:** `catalog-s3-contract-decision` · **pri:** `Medium` · **size:** `S`

## Anchors

- ai_docs/plans/2026-12-16-s3-language-service-edits.md
- ai_docs/design/2026-09-21-tsc-mcp-design.md

## Acceptance

- Decision record covers ten operations, discovery/selection and new-file/command-output dependency on S4. Anchors: parent design:188–200; S1 diagnostic_details contract

## Evidence

At d9e7dec7e7c926fb67bbf750bda553ae353f7ce1, src/tools/catalog.ts:22–47 registers the existing 24 descriptors; the proposed mechanisms are absent. Parent/S1 catalog and source seams substantiate this feature proposal, not a current failing-test claim.

## Context

BLOCKED: operator edit schemas and tools/list budget — record selectors, range/format inputs and action support

Reach L0; origin pre-existing omission; impact P1 against catalog objective; proposed Medium feature priority. Public/API/tools-list/dependency/undo decisions remain unapproved. Operator decision required before dependent implementation.

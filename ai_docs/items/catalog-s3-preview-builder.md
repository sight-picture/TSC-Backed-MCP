# catalog-s3-preview-builder

**row:** `catalog-s3-preview-builder` · **pri:** `Medium` · **size:** `L`

## Anchors

- `ai_docs/plans/2026-12-16-s3-language-service-edits.md`
- `ai_docs/design/2026-09-21-tsc-mcp-design.md`
- `src/tools/catalog.ts`
- `src/compiler/edits.ts`
- `src/worker/handlers/edits.ts`
- `src/host/runtime.ts`

## Acceptance

- Shared FileTextChanges preview construction extracted from compiler/edits.ts:123–145; rename behavior unchanged and second LS edit uses exact snapshot/hash/diff/diagnostics/pin path

## Evidence

At d9e7dec7e7c926fb67bbf750bda553ae353f7ce1, src/tools/catalog.ts:22–47 registers the existing 24 descriptors; the proposed mechanisms are absent. Parent/S1 catalog and source seams substantiate this feature proposal, not a current failing-test claim.

## Context

Shared FileTextChanges preview construction extracted from compiler/edits.ts:123–145; rename behavior unchanged and second LS edit uses exact snapshot/hash/diff/diagnostics/pin path

Reach L0; origin pre-existing omission; impact P1 against catalog objective; proposed Medium feature priority. Operator approved the linked plan on 2026-12-26. Re-derive scope and mechanisms before cold implementation planning.

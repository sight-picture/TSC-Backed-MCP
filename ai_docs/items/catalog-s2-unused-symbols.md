# catalog-s2-unused-symbols

**row:** `catalog-s2-unused-symbols` · **pri:** `Medium` · **size:** `L` · **deps:** `catalog-s2-module-graph`

## Anchors

- `ai_docs/plans/2026-12-16-s2-analysis-catalog.md`
- `ai_docs/design/2026-09-21-tsc-mcp-design.md`
- `src/tools/catalog.ts`
- `src/compiler/project.ts`
- `src/worker/context.ts`

## Acceptance

- find_unused_symbols whole-program/export reachability; reachable export excluded, unreachable reported. Parent testing strategy explicitly distinguishes TS local diagnostics

## Evidence

At d9e7dec7e7c926fb67bbf750bda553ae353f7ce1, src/tools/catalog.ts:22–47 registers the existing 24 descriptors; the proposed mechanisms are absent. Parent/S1 catalog and source seams substantiate this feature proposal, not a current failing-test claim.

## Context

find_unused_symbols whole-program/export reachability; reachable export excluded, unreachable reported. Parent testing strategy explicitly distinguishes TS local diagnostics

Reach L0; origin pre-existing omission; impact P1 against catalog objective; proposed Medium feature priority. Operator approved the linked plan on 2026-12-26. Re-derive scope and mechanisms before cold implementation planning.

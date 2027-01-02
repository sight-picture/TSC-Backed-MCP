# catalog-s2-semantic-grep

**row:** `catalog-s2-semantic-grep` · **pri:** `Medium` · **size:** `L` · **deps:** `mcp-cancel-falsy-request-id`

## Anchors

- `ai_docs/plans/2026-12-16-s2-analysis-catalog.md`
- `ai_docs/design/2026-09-21-tsc-mcp-design.md`
- `src/tools/catalog.ts`
- `src/compiler/project.ts`
- `src/worker/context.ts`

## Acceptance

- semantic_grep with real enforceable execution bound and compiler-based excluded ranges; comments/literals excluded, expression hits retained, adversarial regex cannot hang host. S1 Out of scope/deferred and review record

## Evidence

At d9e7dec7e7c926fb67bbf750bda553ae353f7ce1, src/tools/catalog.ts:22–47 registers the existing 24 descriptors; the proposed mechanisms are absent. Parent/S1 catalog and source seams substantiate this feature proposal, not a current failing-test claim.

## Context

semantic_grep with real enforceable execution bound and compiler-based excluded ranges; comments/literals excluded, expression hits retained, adversarial regex cannot hang host. S1 Out of scope/deferred and review record

Reach L0; origin pre-existing omission; impact P1 against catalog objective; proposed Medium feature priority. Operator approved the linked plan on 2026-12-26. Re-derive scope and mechanisms before cold implementation planning.

## Notes

At 008eca7 source inspection and compiler probes produced a conditional 20-file plan. MCP SDK 1.32.2 drops cancellation IDs 0 and empty string, upstream PR 3044 still open when checked. Operator D5/V3 prerequisite and D8 semantics questions pending. No implementation. Report .worktrees/s2-semantic-grep.report.md. Resume by re-deriving live SDK and lane state.

2027-01-01 review at 8d3121e. Operator accepts waiting for all-ID cancellation. Replan only after both prerequisites land. See .worktrees/s2-semantic-grep.report.md.

2027-01-02. PR #313 delivers ordinary cancellation. Replan once the SDK handles zero and empty IDs. Keep the execution bound and compiler range requirements.

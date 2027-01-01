# catalog-s3-diagnostic-fixes

**row:** `catalog-s3-diagnostic-fixes` · **pri:** `Medium` · **size:** `L`

## Anchors

- `ai_docs/plans/2026-12-16-s3-language-service-edits.md`
- `ai_docs/design/2026-09-21-tsc-mcp-design.md`
- `src/tools/catalog.ts`
- `src/compiler/edits.ts`
- `src/worker/handlers/diagnostics.ts`
- `src/tools/diagnostic-details.ts`
- `test/diagnostic-details.test.ts`
- `src/worker/handlers/edits.ts`
- `src/host/runtime.ts`

## Acceptance

- Discover code_fix candidates in diagnostic_details and preview. Select by exact current fixName and actionId. Refuse stale, ambiguous, partial or unsupported actions without staging. Apply only the selected text changes. Include opt-in layer-5 preview/apply/revert of every exposed operation in a disposable real-repo worktree; reject affected dependency-graft paths, prove exact edited tree/diagnostics policy, restore hashes and verify primary HEAD/status/worktree list plus dependency survival. Run alone; never in CI or parallel gates.

## Evidence

At d9e7dec7e7c926fb67bbf750bda553ae353f7ce1, src/tools/catalog.ts:22–47 registers the existing 24 descriptors; the proposed mechanisms are absent. Parent/S1 catalog and source seams substantiate this feature proposal, not a current failing-test claim.

## Context

Discover code_fix candidates in diagnostic_details and preview. Select by exact current fixName and actionId. Refuse stale, ambiguous, partial or unsupported actions without staging. Apply only the selected text changes.

Reach L0; origin pre-existing omission; impact P1 against catalog objective; proposed Medium feature priority. Operator approved the linked plan on 2026-12-26. Re-derive scope and mechanisms before cold implementation planning.

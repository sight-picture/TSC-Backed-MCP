# preview-summary-workspace — Bind preview summaries to the producing workspace

**row:** `preview-summary-workspace` · **pri:** `Medium` · **size:** `M` · **verified:** `0a6538fad598e474a7ebf25b63085ab5b45512df` · **deps:** `preview-reply-after-close`

## Anchors

- `src/tools/rename.ts`
- `src/host/runtime.ts`
- `test/runtime.test.ts`

## Acceptance

- [ ] Start an implicit rename preview with one workspace. Hold the post-stage pin sync, then load a sibling. The returned summary uses the producing workspace's relative paths and the staged ID remains usable there.
- [ ] Close the originating workspace during that sync and load a different sole workspace. Return the original workspace's error without exposing a stale ID or shaping the result against the replacement.

## Evidence

- L1, pre-existing, P1, I5 at 0a6538f. The host stages at src/host/runtime.ts:280 and awaits sync at :285. The descriptor at src/tools/rename.ts:112–113 re-resolves the optional input ID. Adding a sibling makes resolution ambiguous after staging. Replacing the original selects an unrelated root, making paths absolute via src/tools/shape.ts:29–34 and the returned ID unusable.
- Source evidence. Confirm through the descriptor with controlled delivery before implementation.

## Context

The worker already supplies preview.workspaceId in src/worker/handlers/edits.ts:58. Check summary routing after staging separately from the pre-stage close error.

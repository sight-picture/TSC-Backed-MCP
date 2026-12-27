# preview-reply-after-close — Reject late preview replies after workspace teardown

**row:** `preview-reply-after-close` · **pri:** `Medium` · **size:** `M` · **verified:** `8f892b92f3c129a8106172ee31224cf82503181d`

## Anchors

- `src/host/runtime.ts`
- `src/host/apply.ts`
- `test/runtime.test.ts`

## Acceptance

- [ ] Hold a completed preview reply, close its workspace, then deliver the reply. Return a workspace-specific failure without staging or restoring any state. Preserve other workspaces and normal preview success.

## Evidence

- L1, pre-existing, P2, I5. At 69c7d1b an in-flight renamePreview can receive a valid reply after teardown. src/host/runtime.ts:345–351 deletes its store. Lines 268–272 and 319–324 pass a missing store to src/host/apply.ts:55–56, where stage can throw a bare TypeError.
- Source interleaving. Confirm the failure with controlled response delivery before changing the host.

## Context

Found during preview-pin-sync-race review. This concerns the closed workspace error path. Keep closed state discarded.

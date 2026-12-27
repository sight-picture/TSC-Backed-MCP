# diagnostics-retired-host-invalidation — Preserve invalidation across yielding diagnostic host replacement

**row:** `diagnostics-retired-host-invalidation` · **pri:** `Medium` · **size:** `M` · **verified:** `88b75d62139bd390df9da5c97a7c35113e5705cc`

## Anchors

- `src/worker/handlers/diagnostics.ts`
- `src/worker/handlers.ts`
- `src/worker/context.ts`
- `src/compiler/snapshot-host.ts`
- `test/request-scoped-sync.test.ts`

## Acceptance

- [ ] Warm diagnostics, pause after the first file, rebuild hosts via reload or repair, change the next file preserving size and mtime, invalidate then resume. The request observes the changed source. Preserve current request-scoped membership and later-request behavior.

## Evidence

- L2, pre-existing, P2, I5 at 88b75d6. diagnostics.ts:50–60 retains p/ls/program across an awaited yield. reload in handlers.ts:48–55 or repair in context.ts:194–203 replaces state.projects. Invalidation at handlers.ts:43 then bumps replacement hosts only. Old host version caching at snapshot-host.ts:43–49 keys the hash by unchanged size/mtime and old forced counter, allowing stale text on the resumed request.
- Source interleaving only. Confirm using controlled ordinary fixture execution before implementation.

## Context

Found during read-fanout-project-failures cold review. Failure attribution and retired-host invalidation are distinct mechanisms.

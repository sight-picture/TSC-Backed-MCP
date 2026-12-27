# preview-pin-sync-race — Preserve pins during overlapping previews

**row:** `preview-pin-sync-race` · **pri:** `Medium` · **size:** `M` · **verified:** `0634ddbbe7ee10a84b0fda2dc9cd3a8efac99062`

## Anchors

- `src/host/runtime.ts`
- `src/worker/handlers.ts`
- `src/worker/context.ts`
- `test/runtime.test.ts`
- `test/lru-eviction.test.ts`

## Acceptance

- [ ] Control the ordering of two overlapping previews and a stale retainEdits call. Verify a live staged edit retains its project through LRU pressure, including the interval before its reply reaches the host.
- [ ] Release pins for refused, evicted and consumed edits. Preserve shutdown and failure handling. Show the stale snapshot regression on an unchanged base before implementation.

## Evidence

- L1, pre-existing, P2, I5. At 769cf0e the host snapshots A's live IDs in src/host/runtime.ts:268–276,339. If B is pinned before that snapshot reaches the worker, src/worker/handlers.ts:56–61 and src/worker/context.ts:72–79 delete B. A later sync containing B cannot recreate that pin. LRU at context.ts:92–98 may evict the project while the staged edit remains live.
- Source interleaving only. The sequential tests at test/runtime.test.ts:461 and test/lru-eviction.test.ts:78–111 do not exercise this ordering. Confirm the ordering using controlled delivery before attributing a production failure.

## Context

S3 preview-builder planning. The existing separation of host staging and worker pinning is the seam to verify. Keep this investigation separate from preview construction.

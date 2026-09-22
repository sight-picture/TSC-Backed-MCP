# load-cleanup-on-projects-failure — Unregister a workspace whose first project listing fails

**row:** `load-cleanup-on-projects-failure` · **pri:** `Medium` · **size:** `S`

## Anchors

- `src/host/runtime.ts`
- `test/runtime.test.ts`

## Acceptance

- [ ] A first workspace_load whose reference graph has a broken child config throws, leaves nothing registered and no worker running

## Evidence

- Found while probing C1; pre-existing. — inline-fix re-review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.

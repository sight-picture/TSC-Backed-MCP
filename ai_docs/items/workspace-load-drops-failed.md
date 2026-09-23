# workspace-load-drops-failed — workspace-load-drops-failed

**row:** `workspace-load-drops-failed` · **pri:** `Medium` · **size:** `S`

# workspace-load-drops-failed — Pass the worker failed[] through workspace_load

## Anchors

- `src/host/runtime.ts`

## Acceptance

- [ ] workspace_load on a workspace with one unparseable project returns the same `failed` entries workspace_status does.
- [ ] A test asserts it.

## Evidence

- Code review of S1 Task 3: `load` returns `{...summary, version, projects}` and ignores `failed` from the `projects` request. — cold code review of S1 Tasks 1-22 (2026-09-23).

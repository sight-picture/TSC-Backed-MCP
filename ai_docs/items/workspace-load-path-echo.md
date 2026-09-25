# workspace-load-path-echo — Bound the path echoed by workspace_load errors

**row:** `workspace-load-path-echo` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/host/runtime.ts`
- `test/runtime.test.ts`

## Acceptance

- [ ] A workspace_load call with a 100000-char path returns an error message under 1 KB.
- [ ] Reuses the existing `echo()` truncation helper (added by position-text-echo-unbounded); no second truncation helper.

## Evidence

- HEAD `src/host/runtime.ts:51` `throw new WorkspaceLoadError(`No tsconfig file at ${path}`)`, `:59` same, `:119` `got ${JSON.stringify(path)}`. Sibling of position-text-echo-unbounded (#110).

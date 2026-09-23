# runtime-read-dead-code — runtime-read-dead-code

**row:** `runtime-read-dead-code` · **pri:** `Low` · **size:** `S`

# runtime-read-dead-code — Delete Runtime.read and #flagExternal

## Anchors

- `src/host/runtime.ts`
- `test/broken-tsconfig.test.ts`
- `test/cross-project-refs.test.ts`
- `test/rename-containment.test.ts`

## Acceptance

- [ ] `Runtime.read` and `#flagExternal` no longer exist.
- [ ] The three tests pass through `rt.query`.

## Evidence

- Code review of S1 Task 9: `rg "\.read\(" src` finds no production caller; only those tests call it. — cold code review of S1 Tasks 1-22 (2026-09-23).

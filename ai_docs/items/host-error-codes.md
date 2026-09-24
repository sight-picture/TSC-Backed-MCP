# host-error-codes — Give host-thrown writer/lifecycle errors stable codes

**row:** `host-error-codes` · **pri:** `Low` · **size:** `M`

## Anchors

- `src/host/edit-store.ts`
- `src/host/runtime.ts`
- `src/host/server.ts`
- `test/edit-store.test.ts`

## Acceptance

- [ ] Each of the three errors is a named class carrying a stable code that `errorText` renders as `[Code]`, like worker errors.
- [ ] Tests pin each code.

## Evidence

- revert_last_apply with no history → `Error: Nothing to revert.`; seq 99 → `Error: No applied edit with sequence 99`; after worker kill → `Error: The worker for ws_1 is not running …` (raw/battery*.txt) — see `ai_docs/audits/20260924-0812/report.md`

## Context

Registry-side errors (Unknown workspaceId, No workspace is loaded) are tracked in `registry-error-codes`.

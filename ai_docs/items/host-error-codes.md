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

## Notes

2026-12-10 decision checkpoint: source re-derived at 479ac9c; bare origins remain edit-store.ts:335/342 and runtime.ts:357-359, with errorText at server.ts:26-33 recognizing only existing explicit classes. Fresh cold review conditionally passed the nine-file plan; no implementation or red/green run yet. D8 approval requested for NothingToRevertError / NothingToRevert, UnknownApplySequenceError / UnknownApplySequence, and WorkerNotRunningError / WorkerNotRunning. Preserve existing message bodies/punctuation and isError:true; render named prefix and trailing [Code], document ADR 0004 plus next-minor migration, no version bump. Existing origin and MCP tests will be extended with base-compatible behavioral assertions. Prior internal package-boundary approval does not approve these public identities. Approval question sent; no answer assumed. If cancellation lands first, compare overlapping source and re-review the changed plan.

# uncoded-host-errors — Give the remaining named host errors codes

**row:** `uncoded-host-errors` · **pri:** `Low` · **size:** `L`

## Anchors

- `src/core/error-codes.ts`
- `src/host/supervisor.ts`
- `src/host/edit-store.ts`
- `src/host/runtime.ts`
- `src/core/paths.ts`

## Acceptance

- [ ] Map WorkerCrashError, UnknownEditIdError, PreconditionDriftError, PartialWriteError, RevertConflictError, RevertFailedError, WorkspaceLoadError and other reachable unmapped named host failures. Preserve error precedence. Track the plain vanished-root throw separately in workspace-root-resolution-code.

## Evidence

- Pre-existing, I5, P2. Found while delivering PR #204. New codes are new public identities and need operator approval; the earlier approval covered the codes named then.

## Notes

2027-01-01 review at 8d3121e. Approved client-facing codes for named host failures. Preserve precedence and messages. No changes to containment or permissions.

## Context: the five files land together because one error-code map entry and its throw site change as a pair per error.

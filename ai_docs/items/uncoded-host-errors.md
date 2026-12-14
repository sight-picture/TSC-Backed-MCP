# uncoded-host-errors — Give the remaining named host errors codes

**row:** `uncoded-host-errors` · **pri:** `Low` · **size:** `L` · **verified:** `627270d15d43ec5bb24f3e044aed8d5cc776f976`

## Anchors

- `src/core/error-codes.ts`
- `src/host/supervisor.ts`
- `src/host/edit-store.ts`
- `src/host/runtime.ts`
- `src/core/paths.ts`

## Acceptance

- [ ] WorkerCrashError, UnknownEditIdError, PreconditionDriftError, PartialWriteError, RevertConflictError, RevertFailedError, WorkspaceLoadError and the vanished-root throw in core/paths.ts reach clients with a code.

## Evidence

- Pre-existing, I5, P2. Found while delivering PR #204. New codes are new public identities and need operator approval; the earlier approval covered the codes named then.

## Notes

## Context: the five files land together because one error-code map entry and its throw site change as a pair per error.

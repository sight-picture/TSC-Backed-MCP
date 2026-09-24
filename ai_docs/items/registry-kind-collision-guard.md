# registry-kind-collision-guard — Reject a worker group kind equal to a lifecycle kind

**row:** `registry-kind-collision-guard` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/worker/handlers.ts`
- `test/handler-registry.test.ts`

## Acceptance

- [ ] Registering a handler group whose kind equals a lifecycle kind (the kinds `dispatch` in `src/worker/handlers.ts` serves itself, e.g. `ping`/`info`) fails at registration with a named error.
- [ ] A test pins the rejection.

## Evidence

- HEAD `243a118`: `src/worker/handlers.ts:29` rejects only duplicate kinds (`duplicate worker handler registered for kind`), not a collision with a lifecycle kind.

## Context

Split from `request-path-bare-throws` (backlog-remediate 20260924T201124Z, route `split`). Parent evidence: code review of S1 Task 20 — `rg "throw new Error" src` lists bare throws in `src/compiler/edits.ts`, `src/core/splice.ts`, `src/worker/entry.ts`, `src/tools/rename.ts`; the structural guard only scans `src/worker/handlers/` (cold code review of S1 Tasks 1-22, 2026-09-23). `EmptyGraphError` has no `CODE_BY_ERROR_NAME` entry (S1 final whole-branch review, minor 5).

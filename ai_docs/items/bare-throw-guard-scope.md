# bare-throw-guard-scope — Widen the bare-throw structural guard

**row:** `bare-throw-guard-scope` · **pri:** `Low` · **size:** `S` · **deps:** `request-path-named-errors, rename-difflimit-coded-error`

## Anchors

- `test/structural/read-surface.test.ts`
- `test/structural/scan.ts`

## Acceptance

- [ ] The bare-throw guard also scans the request-path modules that `request-path-named-errors` and `rename-difflimit-coded-error` cleaned (see Evidence), not only `src/worker/handlers/`, and flags `throw Error(` and `reject(new Error(` as well as `throw new Error(`.
- [ ] The registry-parity guard has a synthetic failing case proving it can fail.

## Evidence

- HEAD `243a118`: `test/structural/read-surface.test.ts:139` filters to `src/worker/handlers/`; `test/structural/scan.ts:292` matches only `throw new Error(`.

## Context

Split from `request-path-bare-throws` (backlog-remediate 20260924T201124Z, route `split`). Parent evidence: code review of S1 Task 20 — `rg "throw new Error" src` lists bare throws in `src/compiler/edits.ts`, `src/core/splice.ts`, `src/worker/entry.ts`, `src/tools/rename.ts`; the structural guard only scans `src/worker/handlers/` (cold code review of S1 Tasks 1-22, 2026-09-23). `EmptyGraphError` has no `CODE_BY_ERROR_NAME` entry (S1 final whole-branch review, minor 5).

## Notes

- 2026-09-28: `ts7-read-tools` extends this guard's scope to `src/lsp/` (same block, `test/structural/read-surface.test.ts:138-151`), so keep that directory in the widened scope. The `reject(new Error(` form this row adds matters most there, since an LSP client rejects the promises in its pending-request map. Until this row lands, `ts7-lsp-client` pins its failure classes with tests.

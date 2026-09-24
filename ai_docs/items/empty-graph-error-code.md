# empty-graph-error-code — Give EmptyGraphError a worker error code

**row:** `empty-graph-error-code` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/core/error-codes.ts`
- `test/error-codes.test.ts`

## Acceptance

- [ ] `EmptyGraphError` maps to a named worker error code in `CODE_BY_ERROR_NAME` (`src/core/error-codes.ts`), so it no longer crosses IPC as `Unknown`.
- [ ] A test pins the mapping (the error-code map test, or a load of a workspace with zero file-bearing projects asserting the code).

## Evidence

- `src/core/tsconfig-graph.ts:13` defines `EmptyGraphError` (thrown at :49); `src/core/error-codes.ts:29` `CODE_BY_ERROR_NAME` has no entry for it (`rg EmptyGraphError src/core/error-codes.ts` → no match at HEAD `243a118`).

## Context

Split from `request-path-bare-throws` (backlog-remediate 20260924T201124Z, route `split`). Parent evidence: code review of S1 Task 20 — `rg "throw new Error" src` lists bare throws in `src/compiler/edits.ts`, `src/core/splice.ts`, `src/worker/entry.ts`, `src/tools/rename.ts`; the structural guard only scans `src/worker/handlers/` (cold code review of S1 Tasks 1-22, 2026-09-23). `EmptyGraphError` has no `CODE_BY_ERROR_NAME` entry (S1 final whole-branch review, minor 5).

# rename-difflimit-coded-error — Code the rename diffLimit validation error

**row:** `rename-difflimit-coded-error` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/tools/rename.ts`
- `test/rename.test.ts`

## Acceptance

- [ ] An invalid `diffLimit` in `src/tools/rename.ts` raises the repo's named invalid-argument error (same class/code other tool-input validation uses), not a bare `Error`.
- [ ] A test pins the error name/code for a negative or non-integer `diffLimit`.

## Evidence

- HEAD `243a118`: `src/tools/rename.ts:84` `throw new Error('diffLimit must be a non-negative integer')`.

## Context

Split from `request-path-bare-throws` (backlog-remediate 20260924T201124Z, route `split`). Parent evidence: code review of S1 Task 20 — `rg "throw new Error" src` lists bare throws in `src/compiler/edits.ts`, `src/core/splice.ts`, `src/worker/entry.ts`, `src/tools/rename.ts`; the structural guard only scans `src/worker/handlers/` (cold code review of S1 Tasks 1-22, 2026-09-23). `EmptyGraphError` has no `CODE_BY_ERROR_NAME` entry (S1 final whole-branch review, minor 5).

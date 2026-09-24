# request-path-named-errors — Name the worker request-path bare throws

**row:** `request-path-named-errors` · **pri:** `Low` · **size:** `M`

## Anchors

- `src/compiler/edits.ts`
- `src/core/splice.ts`
- `src/worker/entry.ts`
- `src/core/error-codes.ts`

## Acceptance

- [ ] The `throw new Error(` sites in `src/compiler/edits.ts`, `src/core/splice.ts` and `src/worker/entry.ts` throw named error classes, each mapped to a code in `CODE_BY_ERROR_NAME`.
- [ ] A test asserts at least one of these failures reaches the host with its named code rather than `Unknown`.

## Evidence

- HEAD `243a118`: `src/compiler/edits.ts:112`, `src/core/splice.ts:22,25,30,33`, `src/worker/entry.ts:16` (`worker not initialised`) are bare `throw new Error(`.

## Context

Split from `request-path-bare-throws` (backlog-remediate 20260924T201124Z, route `split`). Parent evidence: code review of S1 Task 20 — `rg "throw new Error" src` lists bare throws in `src/compiler/edits.ts`, `src/core/splice.ts`, `src/worker/entry.ts`, `src/tools/rename.ts`; the structural guard only scans `src/worker/handlers/` (cold code review of S1 Tasks 1-22, 2026-09-23). `EmptyGraphError` has no `CODE_BY_ERROR_NAME` entry (S1 final whole-branch review, minor 5).

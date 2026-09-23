# request-path-bare-throws — request-path-bare-throws

**row:** `request-path-bare-throws` · **pri:** `Low` · **size:** `L`

# request-path-bare-throws — Name the remaining request-path bare throws

## Anchors

- `src/compiler/edits.ts`
- `src/core/splice.ts`
- `src/worker/entry.ts`
- `src/tools/rename.ts`
- `src/worker/handlers.ts`

## Acceptance

- [ ] Request-path throws in these files use named classes mapped in the worker error-code map.
- [ ] The structural guard covers the wider scope, `throw Error(` and `reject(new Error(`, and the registry-parity guard has a synthetic failing case.
- [ ] The registry rejects a group kind that equals a lifecycle kind.

## Evidence

- Code review of S1 Task 20: `rg "throw new Error" src` lists these sites; the guard only scans `src/worker/handlers/`. — cold code review of S1 Tasks 1-22 (2026-09-23).

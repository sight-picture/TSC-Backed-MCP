# ts7-refusal-actionable — Make the TypeScript version refusal coded and actionable; publish the supported range

**row:** `ts7-refusal-actionable` · **pri:** `High` · **size:** `M`

## Anchors

- `src/compiler/resolve-typescript.ts:108-117`
- `src/core/error-codes.ts:34`
- `test/resolve-typescript.test.ts`
- `test/error-codes.test.ts`
- `test/mcp-e2e.test.ts:185-190`

## Acceptance

- [ ] An out-of-range TypeScript raises a dedicated coded error (for example `TsUnsupportedVersion`), distinct from the cannot-resolve case, which keeps `TsResolution`. Its message names the found version, the supported range, the fallback (`tsc --noEmit` plus text search), and states that retrying `workspace_load` will not help. It keeps the current clause `typescript supported range is >=<min> <<max>; found <version>` word for word and appends the rest, so the range assertions at `test/matrix/versions.test.ts:99` and `test/runtime.test.ts:110` still hold.
- [ ] The error-code map gains the new class name and its code, and `test/error-codes.test.ts` gains its `TABLE` row; the coverage test (`:49-51`) fails without it.
- [ ] The version-refusal case in `test/mcp-e2e.test.ts:185-190` loads the below-floor workspace from `ts7-refused-fixture` instead of the repo root. It pins the new class name and code over the real stdio protocol in place of `TsResolutionError` and `[TsResolution]` (`:189-190`), and keeps the `[ws_N]` attribution check. On the repo root this case is at or above the ceiling, which `ts7-version-dispatch` turns into a successful load.
- [ ] `test/resolve-typescript.test.ts` pins the error code and message parts for below-floor and at-or-above-ceiling versions.

## Evidence

- `src/compiler/resolve-typescript.ts:112-117` throws a plain `TsResolutionError` (`[TsResolution]`) with no remediation, the same code as cannot-resolve (`:94-97`). The code map is keyed by the error's `name` (`src/core/error-codes.ts:29-46`), so a distinct code needs a distinct class name.
- 2026-09-27 retro canonical issue `tsc-ts7-refusal-blocks-own-repo`: every subagent rediscovered the refusal (19 occurrences, 4 sessions), and the orchestrator started pasting "cannot load this repo; use text search" into every brief.
- Third cold review, 2026-09-28: the Anchors left out `test/mcp-e2e.test.ts`. Its `:185-190` loads the repo root (TypeScript 7.0.2) and pins `^TsResolutionError: \[ws_\d+\] ` and `\[TsResolution\]$` (`:189-190`); a dedicated class and code break both. With that file anchored the row came to 3 production / 4 test files, effective L. The range publication (former Acceptance bullet 2, `src/tools/server-info.ts` and `test/server-info.test.ts`) is a separate regression shape, so it moved to `ts7-range-published` and this row is 2 production / 3 test.

## Context

- Interim and durable: it stops wasted retries now, and after `ts7-version-dispatch` the coded error and the range statement still serve the below-floor case. `ts7-version-dispatch` depends on this row (same file).
- 2026-09-28 (third cold review): this row no longer publishes the supported range; `ts7-range-published` owns that, so the H1's "publish the supported range" and the Anchors' former `src/tools/server-info.ts` / `test/server-info.test.ts` entries are superseded. It now depends on `ts7-refused-fixture`, whose below-floor workspace it uses for the `test/mcp-e2e.test.ts` case. This supersedes Context: after `ts7-version-dispatch` the coded error still serves the below-floor case, and `ts7-version-dispatch` depends on this row both for the shared resolver file and because the e2e case must be off the repo root first.

## Notes

The live stdio workspace_load on the repository root refused TypeScript 7.0.2 with the existing TsResolution identity. A separate below-floor fixture now verifies refusal. The dedicated public error name and code still require operator approval and the public contract migration record.

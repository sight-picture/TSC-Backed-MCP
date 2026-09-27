# ts7-refusal-actionable — Make the TypeScript version refusal coded and actionable; publish the supported range

**row:** `ts7-refusal-actionable` · **pri:** `High` · **size:** `M`

## Anchors

- `src/compiler/resolve-typescript.ts:108-117`
- `src/core/error-codes.ts:34`
- `src/tools/server-info.ts:9-24`
- `test/resolve-typescript.test.ts`
- `test/server-info.test.ts`
- `test/error-codes.test.ts`

## Acceptance

- [ ] An out-of-range TypeScript raises a dedicated coded error (for example `TsUnsupportedVersion`), distinct from the cannot-resolve case. Its message names the found version, the supported range, the fallback (`tsc --noEmit` plus text search), and states that retrying `workspace_load` will not help.
- [ ] `SERVER_INSTRUCTIONS` and the `server_info` result state the supported range, derived from `MIN_TS_VERSION` / `MAX_TS_VERSION` rather than a copied literal, so an agent can check a workspace before loading it.
- [ ] Tests pin the error code and message parts for below-floor and at-or-above-ceiling versions, and pin the range in `server_info`.

## Evidence

- `src/compiler/resolve-typescript.ts:112-117` throws a plain `TsResolutionError` (`[TsResolution]`) with no remediation, the same code as cannot-resolve (`:94-97`). `src/tools/server-info.ts:9-15` never states the range and `server_info` returns only name/version/protocol (`:22-24`).
- 2026-09-27 retro canonical issue `tsc-ts7-refusal-blocks-own-repo`: every subagent rediscovered the refusal (19 occurrences, 4 sessions), and the orchestrator started pasting "cannot load this repo; use text search" into every brief.

## Context

- Interim and durable: it stops wasted retries now, and after `ts7-version-dispatch` the coded error and the range statement still serve the below-floor case. `ts7-version-dispatch` depends on this row (same file).

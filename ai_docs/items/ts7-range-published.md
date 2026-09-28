# ts7-range-published — Publish the supported TypeScript range in server_info and the server instructions

**row:** `ts7-range-published` · **pri:** `High` · **size:** `S`

## Anchors

- `src/tools/server-info.ts:9-24`
- `test/server-info.test.ts`

## Acceptance

- [ ] `SERVER_INSTRUCTIONS` and the `server_info` result state the supported range. The range is derived from the resolver's `MIN_TS_VERSION` / `MAX_TS_VERSION` constants, not a copied literal, so an agent can check a workspace before loading it.
- [ ] `test/server-info.test.ts` pins the range in the `server_info` result and in `SERVER_INSTRUCTIONS`, built from the same constants.
- [ ] `SERVER_INSTRUCTIONS` stays under the 800-character cap and keeps the points that `test/mcp-e2e.test.ts:93-102` pins. It is 535 characters at `f55f097`.

## Evidence

- `src/tools/server-info.ts:9-15` never states the range, and `server_info` returns only name, version and protocol (`:22-24`). The constants are `src/compiler/resolve-typescript.ts:5` and `:12`.
- 2026-09-27 retro canonical issue `tsc-ts7-refusal-blocks-own-repo`: every subagent rediscovered the refusal (19 occurrences, 4 sessions). Nothing let an agent learn the range without a failed `workspace_load`.
- Third cold review, 2026-09-28: this was bullet 2 of `ts7-refusal-actionable`. Pinning that row's new error class and code over the real protocol adds `test/mcp-e2e.test.ts` to it, so the row came to 3 production / 4 test files, effective L. This separate regression shape (one production file, one test file) became its own row.

## Context

- Unblocked. `ts7-version-dispatch` depends on it: that row rewrites the range statement to describe both backends.

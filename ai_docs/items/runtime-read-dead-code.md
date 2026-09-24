# runtime-read-dead-code — runtime-read-dead-code

**row:** `runtime-read-dead-code` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/host/runtime.ts`
- `test/broken-tsconfig.test.ts`
- `test/cross-project-refs.test.ts`
- `test/rename-containment.test.ts`

## Acceptance

- [ ] `Runtime.read` and `#flagExternal` no longer exist.
- [ ] The three tests pass through `rt.query`.

## Evidence

- Code review of S1 Task 9: `rg "\.read\(" src` finds no production caller; only those tests call it. — cold code review of S1 Tasks 1-22 (2026-09-23).
## Deepener notes (plan 20260924T201124Z_backlog-remediate)

Full stanza fields moved here to keep the plan stanza under the 5120-byte bound. Authoritative for the executor alongside the stanza.

### Diagnosis

Confirmed dead in production at HEAD `243a118`: `src/host/runtime.ts:203` `read<T>` is a raw pass-through whose only extra is `src/host/runtime.ts:209` calling `#flagExternal` (`src/host/runtime.ts:246-256`; adds `queriedFileExternal` and per-item `external`). No `src/` caller of `read` exists (rg over `src`/`test` for `.read(`/`.read<`, `['read']`, `prototype.read`; the TS MCP could not load because this repo's own `typescript` is 7.0.2, outside its supported range, so the probe is Grep-only). Every agent-facing read tool goes through `query` (`src/host/runtime.ts:217-236`), which does NOT flag externals. That flagging lives in the tool layer: `relativizer` (`src/tools/shape.ts:17-30`) plus `usageResult`/`symbolsResult` (`src/tools/shape.ts:52`, `src/tools/shape.ts:72`). The row understates the test fallout. It names 3 test files, but 33 `rt.read`/`fresh.read` call sites span 6 files: `test/broken-tsconfig.test.ts` (11), `test/refresh.test.ts` (7), `test/runtime.test.ts` (6), `test/rename-containment.test.ts` (5), `test/cross-project-refs.test.ts` (2), `test/diagnostics-owner.test.ts` (2). Only `test/rename-containment.test.ts:69-131` asserts the `#flagExternal` output (`queriedFileExternal`, `items[].external`); all other sites use `read` only as a raw worker call.

### Risks

Stale anchor: the row and the detail file say "three tests"; the live count is 6 files and 33 sites (the Acceptance bullet "The three tests pass through `rt.query`" should read as "every former `read` caller"). The `rename-containment` re-point has an assertion-shape change (`false` becomes absent; per-item `external` becomes the grouped `external` list). The executor must confirm the tool-layer envelope still distinguishes the in-root consumer hit from the outside-root lib hit, not merely that the call succeeds. Conflict edges (file overlap only, no build-order dependency): `test/runtime.test.ts` is shared with `worker-debug-kinds` (order 2), whose gate on `boom`/`crash` touches `:116` (`kind: 'crash'`) and the `:231` comment "`boom` is a debug kind that throws". Once `boom` is gated, the remaining `rt.query` arm still discriminates, because an argument-won `boom` would reject with UnknownRequest instead of throwing. Whichever lands second should refresh that comment. `test/broken-tsconfig.test.ts` is shared with `noowner-broken-at-build` (order 16), whose Acceptance adds a test there. Fanout probe (shape A, deletion of one symbol): production use sites of `Runtime.read` = 0 outside its defining file, and `#flagExternal` is private to `src/host/runtime.ts`, so `fanoutEstimate: 1` (the defining file) equals `productionFilesTouched: 1`.

# publish-ts7-strategy — Decide the TypeScript 7 strategy before publishing

**row:** `publish-ts7-strategy` · **pri:** `Medium` · **size:** `S`

## Anchors

- `src/compiler/resolve-typescript.ts`
- `README.md`
- `ai_docs/design/2026-09-21-tsc-mcp-design.md`

## Acceptance

- [ ] An operator-approved decision record in `ai_docs/design/` states how the published server treats TypeScript 7 (native compiler, no JavaScript LanguageService API): e.g. (a) documented unsupported with the current clear refusal, (b) a planned second backend, or (c) waiting on an upstream API, with the trigger to revisit.
- [ ] `README.md` states the supported TypeScript range and the TS 7 position in one place a new user reads before installing.

## Evidence

- HEAD `532d9cb`: `src/compiler/resolve-typescript.ts` refuses `typescript` >= 7.0.0 by version ceiling (tested by `test/resolve-typescript.test.ts` "refuses typescript 7.0.2 via the version ceiling"); README "Its own compiler" bullet: supported `>=5.6.0 <7.0.0`. This repo's own devDependency is already `typescript ^7.0.2`, so published users on TS 7 projects get a refusal. Operator decision 2026-09-24: internal use during testing, then publish like Roslyn-Backed-MCP.

## TS 7 findings (2026-09-24, probed installed typescript@7.0.2)

| Surface | Status | Covers |
|---|---|---|
| JS compiler API (`typescript` main export, today's backend) | Removed: `.` exports only `lib/version.cjs` | none |
| `typescript/unstable/sync`, `/unstable/async` (+ `unstable/ast/*`) | Present, marked unstable; JSON-RPC to the native compiler | Checker-level only: symbols, types, signatures, `getReferencesToSymbolInFile`, `getReferencedSymbolsForNode`, diagnostics, AST. No rename, navigateTo, call hierarchy, implementations |
| `tsc --lsp --stdio` (serverInfo `typescript-go` 7.0.2) | Present; live `initialize` handshake succeeded | Declares references, definition, typeDefinition, implementation, rename, callHierarchy, documentSymbol, workspaceSymbol, hover, signatureHelp, diagnostic, codeAction and more; NO typeHierarchyProvider |

Probe script: session scratchpad `lsp-probe.mjs` (spawns `node_modules/typescript/bin/tsc --lsp --stdio`, sends `initialize`, prints capability keys).

## Recommendation (orchestrator, pending operator decision)

- Add a second backend for TS 7 that drives the workspace's own `tsc --lsp`; keep the 5.6-6.x LanguageService backend. The LSP is the stable, editor-backed surface; use `unstable/*` only to fill gaps (type hierarchy, syntax tree, symbol_info detail).
- Host-side safety layer (hash-guarded apply, undo, diagnostics delta, file/line/text addressing) is backend-agnostic; an LSP rename `WorkspaceEdit` feeds the existing preview/apply pipeline. "Your own compiler" still holds.
- Do not block v1 publish on it: publish as 5.6-6.x with the clear TS 7 refusal plus a README line that a TS 7 backend is planned; build the LSP backend as the next major slice after `ts7-lsp-backend-spike`.
- Unverified: only declared capabilities were read; response correctness/completeness and typescript-go's handling of solution-style tsconfigs / project references are open (the spike answers them).

## Notes

- 2026-09-27: the spike plan (`ai_docs/design/2026-09-24-ts7-lsp-spike.md:95-106`, GO) had never been filed. It is now tracked as High rows `ts7-lsp-client` → `ts7-workspace-model` → `ts7-read-tools` + `ts7-rename-pipeline` → `ts7-version-dispatch`, plus `ts7-unstable-gaps` (after `ts7-read-tools`) and the interim `ts7-refusal-actionable` (lands first; `ts7-version-dispatch` depends on it).
- This row still owns the operator decision and the README position. Those rows implement option (b), the recommended second backend.
- Source: 2026-09-27 retrospective issue `tsc-ts7-refusal-blocks-own-repo` (19 refusals across 4 sessions, including this repo's own workspace).
- 2026-09-28: the TS 7 version-matrix tree moved out of `ts7-version-dispatch` into `ts7-matrix-tree` (High, after `ts7-version-dispatch`). `ts7-unstable-gaps` flips the unsupported expectations of both rows as it fills tools.
- 2026-09-28 (third cold review): two High rows joined the chain. `ts7-refused-fixture` moves the tests that loaded the repo root as a must-refuse workspace onto a below-floor fixture; `ts7-refusal-actionable` and `ts7-version-dispatch` depend on it. `ts7-range-published` took the supported-range publication out of `ts7-refusal-actionable`; `ts7-version-dispatch` depends on it. `ts7-matrix-tree` now also depends on the Medium row `matrix-versions-single-source`, which depends on `matrix-install-typed-import`.
- 2026-09-28 (fourth cold-review fix pass): `ts7-degraded-result-field` (High, S) joined the chain, and `ts7-read-tools` depends on it. It gives read results one field for what a backend cannot supply, so the TS 7 rows state gaps in the result and leave tool descriptions unchanged (`tools/list` is at 21546 of 21548 B). `ts7-unstable-gaps` now depends on `ts7-version-dispatch` as well as `ts7-read-tools`. It is sized L (6 production / 3 test files), with a split plan in its Notes.

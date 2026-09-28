# ts7-version-dispatch — Route TypeScript >= 7 workspaces to the LSP backend instead of refusing

**row:** `ts7-version-dispatch` · **pri:** `High` · **size:** `M` · **deps:** `ts7-read-tools, ts7-rename-pipeline, ts7-refusal-actionable, ts7-range-published, ts7-refused-fixture`

## Anchors

- `src/compiler/resolve-typescript.ts:5-117`
- `src/worker/context.ts:54-66`
- `src/lsp/workspace.ts`
- `src/tools/server-info.ts:9-24`
- `README.md`
- `test/resolve-typescript.test.ts:98`
- `test/matrix/versions.test.ts:95-101`
- `test/server-info.test.ts`

## Acceptance

- [ ] A workspace whose own `typescript` is >= 7.0.0 loads on the LSP backend; 5.6–6.x keeps the LanguageService backend; below 5.6 is still refused.
- [ ] The anchored resolver test "refuses typescript 7.0.2 via the version ceiling" is replaced by a dispatch test (7.x selects the LSP backend); the refusal test stays for below-floor.
- [ ] The router registers the LSP handler groups that `ts7-read-tools` and `ts7-rename-pipeline` built. The router is `src/lsp/workspace.ts`, or wherever `ts7-workspace-model` placed it. For every kind with no registered handler, it returns the backend-unsupported coded error that `ts7-lsp-client` adds, never `UnknownRequest`, `Unknown` or a crash. At this row those kinds are `type_hierarchy`, `get_syntax_tree` and `symbol_info`. Re-derive the list against the handlers present when implementing; `ts7-unstable-gaps` registers its own groups when it lands. `find_references` with `only` set raises the same error from its own handler (`ts7-read-tools`). The message says the tool is unsupported on this TypeScript 7 backend. It names the workspace's TypeScript version and `ts7-unstable-gaps`.
- [ ] Plain `find_references` on a TS 7 workspace returns its hits without `w` marks. It also carries the write-classification entry that `ts7-read-tools` puts in the degradation field (`ts7-degraded-result-field`), so no hit is presented as a confirmed read.
- [ ] The TS 7 block of `test/matrix/versions.test.ts` (`:95-101`, "TypeScript 7.x (the native Go port) is refused") becomes the dispatch proof. It runs on this repo's own root tsconfig (devDependency `typescript ^7.0.2`), the retro's failing case. `workspace_load` succeeds on the LSP backend, and `find_references` returns hits. Each unsupported tool gets one test, and so does each `only` value (`writes`, `type-positions`). Each test asserts the error code and that the message names `ts7-unstable-gaps`. One more test pins the write-classification entry on plain `find_references`. The no-stray-scratch test (`:103-108`) stays.
- [ ] `README.md` describes both backends and the capabilities still pending `ts7-unstable-gaps`. So do `SERVER_INSTRUCTIONS` and the `server_info` range statement in `src/tools/server-info.ts`, which `ts7-range-published` derives from the resolver's version constants. `test/server-info.test.ts` pins the new statement. `SERVER_INSTRUCTIONS` stays under the 800-character cap that `test/mcp-e2e.test.ts:101` pins.
- [ ] No test outside this row's anchors still loads the repo root as a workspace that must be refused. `ts7-refused-fixture` and `ts7-refusal-actionable` move the three that did (see Evidence). Re-derive this with a search for `resolve('tsconfig.json')` under `test/` when implementing.

## Evidence

- `src/compiler/resolve-typescript.ts:12` (`MAX_TS_VERSION = '7.0.0'`) and `:112-117` refuse >= 7; `src/worker/context.ts:56` calls it in the worker's `initState`.
- 2026-09-27 retro canonical issue `tsc-ts7-refusal-blocks-own-repo`: 19 refusals across 4 sessions (`TsResolutionError: typescript supported range is >=5.6.0 <7.0.0; found 7.0.2`); agents fell back to grep, including the reference proof behind a dead-code deletion.
- Spike `ai_docs/design/2026-09-24-ts7-lsp-spike.md:104` lists this row. Its tool map (`:67-81`) gives `type_hierarchy` and `get_syntax_tree` no LSP source, `symbol_info` only hover markdown, and the `find_references` `w` flag and `only: 'type-positions'` no LSP classification.
- Cold review, 2026-09-28: no row's acceptance covered the tools left without an LSP handler once dispatch lands. The existing worker dispatch answers an unregistered kind with `UnknownRequestKindError` (`src/worker/handlers.ts:26-32`, `src/core/request-errors.ts:31-36`), so an LSP-backed dispatch modeled on it would report these tools as unknown requests.
- Second cold review, 2026-09-28: this row's version-matrix work was mis-anchored, so it moved to `ts7-matrix-tree`. The row asked for per-tool tests in "the matrix read-surface suite on the TS 7 tree" but anchored only `test/matrix/install.mjs:9`. That suite (`test/matrix/read-surface.test.ts:64-80`) runs the `CONTRACTS` table (`test/tool-contracts.ts`) over `VERSIONS` from `test/helpers/matrix.ts:4`, which copies the installer's list. The table's success rows for the unsupported tools would fail on a TS 7 tree.
- `SERVER_INSTRUCTIONS` and the `server_info` result live in `src/tools/server-info.ts:9-24`, and `test/server-info.test.ts` pins that tool. Describing both backends edits both files, which the Anchors list had left out.
- Third cold review, 2026-09-28: the Anchors re-derived in the second review still missed three tests that load this repo's root tsconfig as the workspace that must be refused: `test/runtime.test.ts:109-112`, `test/supervisor.test.ts:88-93` and `test/mcp-e2e.test.ts:185-190`. Each fails once this row loads TypeScript 7, and each guards a real failure path, so each moves to a below-floor workspace first: the first two in `ts7-refused-fixture`, the third in `ts7-refusal-actionable`, which rewrites those lines anyway. This row therefore stays 4 production / 3 test. The only other tests that rely on the root's TypeScript 7 being refused are this row's own flip targets (`test/matrix/versions.test.ts:95-101`, `test/resolve-typescript.test.ts:98-105`).
- Fourth cold-review fix pass, 2026-09-28: nothing carried the plain `find_references` statement to the agent. `usageResult` (`src/tools/shape.ts:44-54`) rebuilds the result from fixed fields and drops everything else. `ts7-degraded-result-field` now adds the field. `ts7-read-tools` sets the entry and raises the `only` error, both in the `find_references` handler that `ts7-unstable-gaps` extends. If the router held that branch instead, filling it would edit `src/lsp/workspace.ts`, which `ts7-unstable-gaps` did not anchor.
- Same pass: a handler group module is reachable only through an import in a registry, as `src/worker/handlers.ts:16-31` shows for the worker. This row therefore registers the groups built by its dependencies, and `ts7-read-tools` and `ts7-rename-pipeline` test their handlers directly. Anchors and size are unchanged at 4 production / 3 test files.

## Context

- Depends on `ts7-read-tools`, `ts7-rename-pipeline` (the core backend) and `ts7-refusal-actionable` (same file; land the interim fix first). Decision row: `publish-ts7-strategy`, which still owns the operator decision and README position.

## Notes

- 2026-09-28: `ts7-matrix-tree` depends on this row. It adds the TS 7 tree to `test/matrix` and moves this row's per-tool unsupported pins from the TS 7 block of `versions.test.ts` into the contract table.
- 2026-09-28 (third cold review): this supersedes Context's dependency line. The row depends on `ts7-read-tools` and `ts7-rename-pipeline` (the core backend); `ts7-refusal-actionable` (same resolver file, and it moves the e2e refusal case off the repo root); `ts7-range-published` (same file, `src/tools/server-info.ts`); and `ts7-refused-fixture` (moves the runtime and supervisor refusal cases off the repo root). When this row lands, `test/matrix/install.mjs:41-42` and `test/fixtures/package.json:4` still say the version ceiling refuses the root's TypeScript 7; `ts7-matrix-tree` corrects both.
- 2026-09-28 (fourth cold-review fix pass): Acceptance bullets 3 and 4 changed. This row now registers the LSP handler groups its dependencies built, and it maps kinds with no registered handler to the unsupported error. The `only` branch and the write-classification entry moved into the `find_references` handler of `ts7-read-tools`. The entry travels in the field that `ts7-degraded-result-field` adds, which this row reaches through `ts7-read-tools`. `ts7-unstable-gaps` now depends on this row.

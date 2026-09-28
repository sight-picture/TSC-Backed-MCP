# ts7-version-dispatch — Route TypeScript >= 7 workspaces to the LSP backend instead of refusing

**row:** `ts7-version-dispatch` · **pri:** `High` · **size:** `M` · **deps:** `ts7-read-tools, ts7-rename-pipeline, ts7-refusal-actionable`

## Anchors

- `src/compiler/resolve-typescript.ts:5-117`
- `src/worker/context.ts:54-66`
- `src/lsp/workspace.ts`
- `README.md`
- `test/resolve-typescript.test.ts:98`
- `test/matrix/install.mjs:9`
- `test/matrix/versions.test.ts`

## Acceptance

- [ ] A workspace whose own `typescript` is >= 7.0.0 loads on the LSP backend; 5.6–6.x keeps the LanguageService backend; below 5.6 is still refused.
- [ ] The anchored resolver test "refuses typescript 7.0.2 via the version ceiling" is replaced by a dispatch test (7.x selects the LSP backend); the refusal test stays for below-floor.
- [ ] `test/matrix` gains a TS 7 tree (`VERSIONS` in the anchored matrix installer), and the matrix read-surface suite runs against it.
- [ ] Every tool the LSP backend has no handler for returns the backend-unsupported coded error that `ts7-lsp-client` adds, never `UnknownRequest`, `Unknown` or a crash. At this row that is `type_hierarchy`, `get_syntax_tree`, `symbol_info`, and `find_references` with `only` set; re-derive the list against the LSP handlers present when implementing (`ts7-read-tools`, plus `ts7-unstable-gaps` if it landed first). The message says the tool is unsupported on this TypeScript 7 backend and names the workspace's TypeScript version and `ts7-unstable-gaps`. The mapping lives in the LSP-backed dispatch (`src/lsp/workspace.ts`, or wherever `ts7-workspace-model` placed the router).
- [ ] Plain `find_references` on a TS 7 workspace returns its hits without `w` marks and states that write classification is unavailable, so no hit is presented as a confirmed read.
- [ ] The matrix read-surface suite on the TS 7 tree has one test per unsupported tool, and one per `only` value. Each asserts the error code and that the message names `ts7-unstable-gaps`. Another test pins that statement on plain `find_references`.
- [ ] This repo's own root tsconfig (devDependency `typescript ^7.0.2`) loads through `workspace_load`, and `find_references` returns hits on it: the retro's failing case.
- [ ] `README.md` and the `server_info` range statement describe both backends and the capabilities still pending `ts7-unstable-gaps`.

## Evidence

- `src/compiler/resolve-typescript.ts:12` (`MAX_TS_VERSION = '7.0.0'`) and `:112-117` refuse >= 7; `src/worker/context.ts:56` calls it in the worker's `initState`.
- 2026-09-27 retro canonical issue `tsc-ts7-refusal-blocks-own-repo`: 19 refusals across 4 sessions (`TsResolutionError: typescript supported range is >=5.6.0 <7.0.0; found 7.0.2`); agents fell back to grep, including the reference proof behind a dead-code deletion.
- Spike `ai_docs/design/2026-09-24-ts7-lsp-spike.md:104` lists this row. Its tool map (`:67-81`) gives `type_hierarchy` and `get_syntax_tree` no LSP source, `symbol_info` only hover markdown, and the `find_references` `w` flag and `only: 'type-positions'` no LSP classification.
- Cold review, 2026-09-28: no row's acceptance covered the tools left without an LSP handler once dispatch lands. The existing worker dispatch answers an unregistered kind with `UnknownRequestKindError` (`src/worker/handlers.ts:26-32`, `src/core/request-errors.ts:31-36`), so an LSP-backed dispatch modeled on it would report these tools as unknown requests.

## Context

- Depends on `ts7-read-tools`, `ts7-rename-pipeline` (the core backend) and `ts7-refusal-actionable` (same file; land the interim fix first). Decision row: `publish-ts7-strategy`, which still owns the operator decision and README position.

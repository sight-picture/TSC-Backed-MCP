# ts7-version-dispatch — Route TypeScript >= 7 workspaces to the LSP backend instead of refusing

**row:** `ts7-version-dispatch` · **pri:** `High` · **size:** `M` · **deps:** `ts7-read-tools, ts7-rename-pipeline, ts7-refusal-actionable`

## Anchors

- `src/compiler/resolve-typescript.ts:5-117`
- `src/worker/context.ts:54-66`
- `README.md`
- `test/resolve-typescript.test.ts:98`
- `test/matrix/install.mjs:9`
- `test/matrix/versions.test.ts`

## Acceptance

- [ ] A workspace whose own `typescript` is >= 7.0.0 loads on the LSP backend; 5.6–6.x keeps the LanguageService backend; below 5.6 is still refused.
- [ ] The anchored resolver test "refuses typescript 7.0.2 via the version ceiling" is replaced by a dispatch test (7.x selects the LSP backend); the refusal test stays for below-floor.
- [ ] `test/matrix` gains a TS 7 tree (`VERSIONS` in the anchored matrix installer), and the matrix read-surface suite runs against it.
- [ ] This repo's own root tsconfig (devDependency `typescript ^7.0.2`) loads through `workspace_load`, and `find_references` returns hits on it: the retro's failing case.
- [ ] `README.md` and the `server_info` range statement describe both backends and the capabilities still pending `ts7-unstable-gaps`.

## Evidence

- `src/compiler/resolve-typescript.ts:12` (`MAX_TS_VERSION = '7.0.0'`) and `:112-117` refuse >= 7; `src/worker/context.ts:56` calls it in the worker's `initState`.
- 2026-09-27 retro canonical issue `tsc-ts7-refusal-blocks-own-repo`: 19 refusals across 4 sessions (`TsResolutionError: typescript supported range is >=5.6.0 <7.0.0; found 7.0.2`); agents fell back to grep, including the reference proof behind a dead-code deletion.
- Spike `ai_docs/design/2026-09-24-ts7-lsp-spike.md:104` lists this row.

## Context

- Depends on `ts7-read-tools`, `ts7-rename-pipeline` (the core backend) and `ts7-refusal-actionable` (same file; land the interim fix first). Decision row: `publish-ts7-strategy`, which still owns the operator decision and README position.

# ts7-unstable-gaps — Fill the tools LSP cannot serve via `typescript/unstable/*`

**row:** `ts7-unstable-gaps` · **pri:** `High` · **size:** `L` · **deps:** `ts7-read-tools, ts7-version-dispatch`

## Anchors

- (new) `src/lsp/unstable.ts`
- (new) `src/lsp/handlers/hierarchy.ts`
- (new) `src/lsp/handlers/structure.ts`
- (new) `test/lsp-unstable-gaps.test.ts`
- `test/matrix/versions.test.ts:95-101`
- `test/tool-contracts.ts`

## Acceptance

- [ ] `type_hierarchy` on TS 7 via `typescript/unstable/sync` checker base types (there is no `typeHierarchyProvider`), in a new `hierarchy` handler group.
- [ ] `get_syntax_tree` on TS 7 via `typescript/unstable/ast/*`, in a new `structure` handler group.
- [ ] `symbol_info` returns structured `kind` / `type` / `signatures` / `doc` via `unstable/sync`, not only hover markdown. It lives in the `symbols` group that `ts7-read-tools` created, the same group where the LanguageService backend keeps it.
- [ ] `find_references` gets its `w` (write) flag from `textDocument/documentHighlight` Read/Write kinds or `unstable/sync`, and `only: 'type-positions'` from `unstable/ast`, in the handler that `ts7-read-tools` built. Once `w` is filled, that handler stops putting the write-classification entry in the degradation field (`ts7-degraded-result-field`). Once an `only` value is served, the handler stops raising the backend-unsupported error for it.
- [ ] The router (`src/lsp/workspace.ts`, or wherever `ts7-workspace-model` placed it) registers the two new groups. A kind that some tool declares as its `workerKind` but that has no registered handler gets the unsupported error (`ts7-version-dispatch`). Registering the groups is therefore what switches that error off for `type_hierarchy` and `get_syntax_tree`. A kind no tool declares still gets `UnknownRequest`, and the dispatch test that pins this keeps passing.
- [ ] The `unstable/*` surface is version-guarded. A missing export or changed shape makes that tool return the backend-unsupported coded error from `ts7-lsp-client` naming the version, never crash. A test simulates the missing export.
- [ ] Each tool filled here stops raising that error on TS 7. Every assertion that pins the error, or the write-classification entry, for a filled tool becomes a success assertion. Those assertions live in the TS 7 block of `test/matrix/versions.test.ts` (`:95-101`) that `ts7-version-dispatch` wrote. After `ts7-matrix-tree` lands, they are the TS 7 expectations in `test/tool-contracts.ts`, where that row moves them.
- [ ] Output parity tests against the LanguageService backend on shared fixtures for each tool above.

## Evidence

- Spike `ai_docs/design/2026-09-24-ts7-lsp-spike.md:63` and `:71`, `:78-80` (no `typeHierarchyProvider`; nothing in LSP serves the syntax tree, structured symbol info, or the write/type-position classification).
- `ai_docs/design/2026-09-24-ts7-lsp-spike.md` § TypeScript 7 support decision: `typescript/unstable/sync` / `unstable/async` / `unstable/ast/*` exist in 7.0.2, marked unstable, checker-level only.
- Second cold review, 2026-09-28: the flip bullet put `ts7-version-dispatch`'s per-tool assertions in `test/matrix/versions.test.ts`, but that row had put them in the read-surface suite. Now they start in the TS 7 block of `versions.test.ts`, and `ts7-matrix-tree` moves them into `test/tool-contracts.ts`. This row anchors both files.
- Fourth cold-review fix pass, 2026-09-28: the Anchors were re-derived. No anchored file held `symbol_info`. The LanguageService backend serves it from `src/worker/handlers/symbols.ts`, and its TS 7 counterpart is the `src/lsp/handlers/symbols.ts` that `ts7-read-tools` creates. The two new handler groups also need registering. A group module is reachable only through an import in a registry, as `src/worker/handlers.ts:16-31` shows for the worker. The result is 6 production / 3 test files, effective L. The write-classification entry and the `only` branch now live in the `find_references` handler (`ts7-read-tools`), so switching them off stays inside this row's anchors.
- Fifth cold review, 2026-09-28: the router bullet said the router answers any kind with no registered handler with the unsupported error. `ts7-version-dispatch` now limits that error to kinds some tool declares as its `workerKind`. Every other kind keeps `UnknownRequest`, as the worker does (`src/worker/handlers.ts:104-111`). The router bullet here follows.

## Context

- Depends on `ts7-read-tools` (extends its navigation handler). Not a dependency of `ts7-version-dispatch`: until this lands, these four capabilities return a coded unsupported error on TS 7 workspaces instead of the whole load being refused. Decision: `docs/adr/0001-typescript-7-support.md`.

## Notes

- 2026-09-28 (fourth cold-review fix pass): this supersedes the first sentence of Context. The row depends on `ts7-read-tools`, whose handlers it extends, and on `ts7-version-dispatch`, whose pins it flips and whose router it registers its groups in. `ts7-version-dispatch` still does not wait for this row.
- Size L (6 production / 3 test files) is not forced. At execution, split it in two. Child (a) takes the `unstable/*` client with its version guard, plus `type_hierarchy`, `get_syntax_tree` and their registration (`unstable.ts`, `hierarchy.ts`, `structure.ts`, `workspace.ts`). Child (b) takes `symbol_info` and the `find_references` flags (`symbols.ts`, `navigation.ts`) and depends on (a). Each child comes out M: its production files plus `test/matrix/versions.test.ts`, `test/tool-contracts.ts` and its own test. After the split, the unsupported-error message names whichever child fills each tool, and the pins in `ts7-version-dispatch` and `ts7-matrix-tree` follow that naming.

## Prerequisite paths

- After the dependency rows merge, re-derive anchors for src/lsp/handlers/navigation.ts, src/lsp/handlers/symbols.ts and src/lsp/workspace.ts.

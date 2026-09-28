# ts7-unstable-gaps — Fill the tools LSP cannot serve via `typescript/unstable/*`

**row:** `ts7-unstable-gaps` · **pri:** `High` · **size:** `M` · **deps:** `ts7-read-tools`

## Anchors

- (new) `src/lsp/unstable.ts`
- (new) `src/lsp/handlers/hierarchy.ts`
- (new) `src/lsp/handlers/structure.ts`
- `src/lsp/handlers/navigation.ts`
- (new) `test/lsp-unstable-gaps.test.ts`
- `test/matrix/versions.test.ts:95-101`
- `test/tool-contracts.ts`

## Acceptance

- [ ] `type_hierarchy` on TS 7 via `typescript/unstable/sync` checker base types (there is no `typeHierarchyProvider`).
- [ ] `get_syntax_tree` on TS 7 via `typescript/unstable/ast/*`.
- [ ] `symbol_info` returns structured `kind` / `type` / `signatures` / `doc` via `unstable/sync`, not only hover markdown.
- [ ] `find_references` `w` (write) flag via `textDocument/documentHighlight` Read/Write kinds or `unstable/sync`, and `only: 'type-positions'` via `unstable/ast`.
- [ ] The `unstable/*` surface is version-guarded: a missing export or changed shape yields, for that tool, the backend-unsupported coded error from `ts7-lsp-client` naming the version, never a crash. A test simulates the missing export.
- [ ] Each tool filled here stops raising that error on TS 7, and every assertion that pins the error for it becomes a success assertion. Those assertions live wherever they are when this row lands. After `ts7-version-dispatch`, they are its per-tool pins in the TS 7 block of `test/matrix/versions.test.ts` (`:95-101`). After `ts7-matrix-tree`, they are the TS 7 expectations in `test/tool-contracts.ts`, where that row moves them. If neither has landed, nothing pins the error yet.
- [ ] Output parity tests against the LanguageService backend on shared fixtures for each tool above.

## Evidence

- Spike `ai_docs/design/2026-09-24-ts7-lsp-spike.md:63` and `:71`, `:78-80` (no `typeHierarchyProvider`; nothing in LSP serves the syntax tree, structured symbol info, or the write/type-position classification).
- `ai_docs/items/publish-ts7-strategy.md` § TS 7 findings: `typescript/unstable/sync` / `unstable/async` / `unstable/ast/*` exist in 7.0.2, marked unstable, checker-level only.
- Second cold review, 2026-09-28: the flip bullet put `ts7-version-dispatch`'s per-tool assertions in `test/matrix/versions.test.ts`, but that row had put them in the read-surface suite. Now they start in the TS 7 block of `versions.test.ts`, and `ts7-matrix-tree` moves them into `test/tool-contracts.ts`. This row anchors both files.

## Context

- Depends on `ts7-read-tools` (extends its navigation handler). Not a dependency of `ts7-version-dispatch`: until this lands, these four capabilities return a coded unsupported error on TS 7 workspaces instead of the whole load being refused. Decision row: `publish-ts7-strategy`.

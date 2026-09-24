# symbol-search-library-declarations — Make includeDeclarations reach node_modules

**row:** `symbol-search-library-declarations` · **pri:** `Medium` · **size:** `S`

## Anchors

- `src/worker/handlers/symbols.ts`

## Acceptance

- [ ] With `includeDeclarations: true`, `getNavigateToItems` is called with `excludeLibFiles` false (or an equivalent), so declarations in `node_modules` packages are searchable as the description says ("Library declarations excluded unless includeDeclarations").
- [ ] Decide whether the compiler's default-lib declaration files are included too; document it in the `includeDeclarations` field description.
- [ ] Test: `symbol_search {query:"useState", includeDeclarations:true}` on a React fixture returns the `@types/react` declaration; without the flag it returns none.

## Evidence

- TradeWise: `symbol_search {query:"useState", includeDeclarations:true, cap:3}` → `{"results":[],"total":0}` (React's `useState` is declared in `node_modules/@types/react/index.d.ts`).
- `symbols.ts:124` passes `excludeLibFiles = true` unconditionally; in TypeScript's navigateTo that flag excludes every file inside `node_modules` as well as default-lib files, so `includeDeclarations` only ever adds project-local `.d.ts` files.
- Source: field test 2026-09-24 (p2c.mjs).
MCP surface audit 2026-09-24: reconfirmed on HEAD; default-lib types also miss (Array, Promise with includeDeclarations → 0) because excludeLibFiles also drops hasNoDefaultLib files. Silent-empty on a documented flag → raised to Medium. See ai_docs/audits/20260924-0812/04_mcp_prompts.md.

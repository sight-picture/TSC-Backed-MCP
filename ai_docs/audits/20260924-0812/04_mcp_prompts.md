# 04 — C3 Prompts & LLM-facing copy

Prompts: N/A (no `prompts` capability; `prompts/list` → -32601).

## Copy review

| # | severity | finding | anchor |
|---|---|---|---|
| P1 | Low | `initialize` returns no `instructions`. The bootstrap rules (ABSOLUTE tsconfig; `workspaceId` required when 2+ are loaded; preview→apply) are only discoverable per tool. The design doc promises "the server's instructions will name ast-grep as the structural route" — not implemented | `src/host/server.ts:21`, `ai_docs/design/2026-09-21-tsc-mcp-design.md:52` |
| P2 | Low | 5 params have no description: `workspace_close.workspaceId`, `rename_apply.editId`, `apply_with_verify.editId`, `revert_apply_by_sequence.{workspaceId,sequence}` | `src/tools/workspace.ts:37`, `src/tools/rename.ts:134`, `src/tools/rename.ts:146`, `src/tools/revert.ts:19` |
| P3 | Low (stale comment) | `revert.ts:4` says "Undo lives in process memory for the session (see backlog: persistence to the scratchpad)"; undo has persisted via `host/undo-store.ts` since then | `src/tools/revert.ts:4` |
| P4 | Low | `symbol_search` claims ranking "exact, prefix, substring, camelCase". TypeScript matches a substring only at a word start: `rived` → 0 hits (Derived exists); `e` with `kinds:['class']` → 0 (Derived, Generic, Deep) | `src/tools/symbol-search.ts:10` |
| P5 | Medium (tracked) | `includeDeclarations` says "Also search .d.ts files", but `excludeLibFiles=true` is hard-wired, so node_modules and default-lib declarations never match (`useState`, `Array`, `Promise` → 0) | row `symbol-search-library-declarations` |
| P6 | Medium (with T1) | `text` is described as "The identifier on that line" but keywords are accepted and silently re-targeted | `src/tools/schema.ts:18` |

Every description is ≤400 chars, states its purpose, and references only tools the profile exposes. The read-only profile's `rename_preview` still mentions `rename_apply`, which is hidden there. That is acceptable: the preview is still useful read-only. Info.

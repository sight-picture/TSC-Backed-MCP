| Field | Content |
|---|---|
| Route | direct |
| Diagnosis | At HEAD `87a5a63` `src/host/server.ts:51` constructs `new McpServer({ name: SERVER_NAME, version: SERVER_VERSION })` with no options, so the initialize result carries no `instructions`. The design (`ai_docs/design/2026-09-21-tsc-mcp-design.md:52`) says the server's instructions name ast-grep as the structural-search route. |
| Approach | Acceptance (verbatim): see `ai_docs/items/server-initialize-instructions.md` — instructions covering: ABSOLUTE root tsconfig path for `workspace_load`; the workspaceId rule (reads may omit it when exactly one workspace is loaded, writers always require it); preview -> apply -> revert; ast-grep for structural (non-semantic) search; e2e asserts they are returned and mention each point; short. Implementation: pass `{ instructions: SERVER_INSTRUCTIONS }` as the McpServer options argument (SDK `ServerOptions.instructions`); define `SERVER_INSTRUCTIONS` as a short constant (4-6 terse lines, agent-facing) next to the other server metadata (`src/tools/server-info.ts` or `server.ts`; keep the file count as small as the chosen home allows). Also mention `workspace_close` when done. Content must match current behavior: verify each claim against the tools (e.g. writers' workspaceId required, `rename_preview` -> `rename_apply`/`apply_with_verify` -> `revert_last_apply`/`revert_apply_by_sequence`). In `test/mcp-e2e.test.ts`, assert `client.getInstructions()` is a non-empty string mentioning `workspace_load`, absolute, `workspaceId`, `rename_preview`, `revert`, and `ast-grep`. |
| Scope | Production 1-2 (`src/host/server.ts`, optionally `src/tools/server-info.ts` for the constant). Tests 1 (`test/mcp-e2e.test.ts`). |
| Tool policy | edit-only |
| Estimated context cost | 15000 |
| Risks | Instructions are part of the initialize result, not tools/list, so `TOOLS_LIST_BYTES_CEILING` is unaffected; still paid once per session, so keep it short. Stale instructions mislead agents: every sentence must match a behavior pinned elsewhere in tests. Sibling `surface-param-descriptions` touches `src/tools/*` and `read-surface.test.ts`; if the constant goes in `src/tools/server-info.ts` there is still no overlap. |
| Validation | `npx tsc --noEmit -p tsconfig.json`; `npx vitest run test/mcp-e2e.test.ts test/structural test/registration.test.ts`; `npm run typecheck && npm test`. |
| Performance review | N/A. |
| CHANGELOG category | Added |
| CHANGELOG entry (draft) | The server now returns `instructions` on initialize: pass an absolute tsconfig to `workspace_load`, the workspaceId rule, the preview -> apply -> revert flow, and ast-grep for structural search. |
| Backlog sync | Close rows: [server-initialize-instructions]. |

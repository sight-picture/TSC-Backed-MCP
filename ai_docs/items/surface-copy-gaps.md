# surface-copy-gaps — Close the LLM-facing copy gaps on the MCP surface

**row:** `surface-copy-gaps` · **pri:** `Low` · **size:** `M`

## Anchors

- `src/host/server.ts`
- `src/tools/workspace.ts`
- `src/tools/rename.ts`
- `src/tools/revert.ts`
- `test/structural/read-surface.test.ts`

## Acceptance

- [ ] `initialize` returns `instructions` covering: ABSOLUTE tsconfig to workspace_load, workspaceId rule, preview→apply→revert, ast-grep for structural search.
- [ ] `workspace_close.workspaceId`, `rename_apply.editId`, `apply_with_verify.editId`, `revert_apply_by_sequence.{workspaceId,sequence}` carry descriptions; a structural test fails on any undescribed input property.
- [ ] `src/tools/revert.ts:4` no longer claims undo is process-memory only.
- [ ] tools/list growth is reconciled with `tools-list-schema-dedup` (shared field fragments, not new prose).

## Evidence

- initialize result has no `instructions`; design doc `2026-09-21-tsc-mcp-design.md:52` says the server instructions name ast-grep (raw/inventory.json)
- 5 inputSchema properties without `description` (01_inventory_mcp.md); revert.ts:4 stale since host/undo-store.ts persistence landed — see `ai_docs/audits/20260924-0812/report.md`

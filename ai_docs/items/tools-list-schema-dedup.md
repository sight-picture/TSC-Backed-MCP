# tools-list-schema-dedup — tools-list-schema-dedup

**row:** `tools-list-schema-dedup` · **pri:** `Low` · **size:** `M`

## Anchors

- `src/tools/schema.ts`
- `src/tools/find-references.ts`
- `src/tools/callers-callees.ts`
- `test/structural/read-surface.test.ts`

## Acceptance

- [ ] Repeated position-field schema/description text is shared, not repeated per tool.
- [ ] The measured SDK `tools/list` size is recorded and `TOOLS_LIST_BYTES_CEILING` is lowered to it.

## Evidence

- Task 20 measurement (proxy serialization): total 23744 bytes, ceiling 23800. — cold code review of S1 Tasks 1-22 (2026-09-23).
Field test 2026-09-24: real SDK wire size of tools/list (client JSON.stringify of the listTools result) is 23898 B with writers (24 tools) and 21554 B with TS_MCP_READONLY=1 — above the 23800 ceiling the structural test approximates. Also: workspace_close.workspaceId, rename_apply/apply_with_verify.editId and revert_apply_by_sequence.workspaceId/sequence carry no description (bare type).
MCP surface audit 2026-09-24 (HEAD ea585a8): wire tools/list = 23938 B full / 21594 B readonly, still above the 23800 ceiling and +40 B since the field test; the structural test (read-surface.test.ts:14) measures a proxy and passes. See ai_docs/audits/20260924-0812/05_mcp_schemas.md.

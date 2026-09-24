# tool-annotation-hints-incomplete — Declare openWorldHint false

**row:** `tool-annotation-hints-incomplete` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/host/server.ts`

## Acceptance

- [ ] Every tool is advertised with `openWorldHint: false`, or the server documents why the MCP default of `true` is correct for it

## Evidence

- `src/host/server.ts:28` declares only two of the four MCP annotation hints: `annotations: { readOnlyHint: t.readOnly, destructiveHint: !t.readOnly }`. `openWorldHint` defaults to `true` per the MCP spec, so every tool on this strictly closed-world server (local tsconfig plus local compiler, no network) is advertised as potentially reaching external entities. — plan-deepener, backlog-remediate run 20260923T032216Z
MCP surface audit 2026-09-24: reconfirmed; idempotentHint is also unset (read tools are idempotent: repeat find_references/project_diagnostics byte-identical). See ai_docs/audits/20260924-0812/05_mcp_schemas.md.
Backlog-remediate 20260924T150322Z (2026-09-24): deferred at planning. Adding openWorldHint:false to all 24 tools costs ~528 B of tools/list; the TOOLS_LIST_BYTES_CEILING guard (test/structural/read-surface.test.ts) was at 23784/23800 and only moves down without operator sign-off. Needs that sign-off, or bytes freed by tools-list-schema-dedup first. idempotentHint needs no change (meaningless for read-only tools; false is correct for writers). Note tools-list-bytes-mirror-fidelity: the guard's mirror does not measure the real wire payload.

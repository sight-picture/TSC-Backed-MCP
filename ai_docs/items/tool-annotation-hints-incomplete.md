# tool-annotation-hints-incomplete — Declare openWorldHint false

**row:** `tool-annotation-hints-incomplete` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/host/server.ts`

## Acceptance

- [ ] Every tool is advertised with `openWorldHint: false`, or the server documents why the MCP default of `true` is correct for it

## Evidence

- `src/host/server.ts:28` declares only two of the four MCP annotation hints: `annotations: { readOnlyHint: t.readOnly, destructiveHint: !t.readOnly }`. `openWorldHint` defaults to `true` per the MCP spec, so every tool on this strictly closed-world server (local tsconfig plus local compiler, no network) is advertised as potentially reaching external entities. — plan-deepener, backlog-remediate run 20260923T032216Z
MCP surface audit 2026-09-24: reconfirmed; idempotentHint is also unset (read tools are idempotent: repeat find_references/project_diagnostics byte-identical). See ai_docs/audits/20260924-0812/05_mcp_schemas.md.

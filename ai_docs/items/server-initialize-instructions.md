# server-initialize-instructions — Return server instructions on initialize

**row:** `server-initialize-instructions` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/host/server.ts`
- `test/mcp-e2e.test.ts`

## Acceptance

- [ ] The `initialize` result carries `instructions` covering: pass an ABSOLUTE root tsconfig path to `workspace_load`; the workspaceId rule (reads may omit it when exactly one workspace is loaded, writers always require it); preview -> apply -> revert; ast-grep for structural (non-semantic) search, as the design promises.
- [ ] An e2e test asserts the instructions are returned and mention each of those points.
- [ ] Instructions stay short (agent-facing, a few lines); they are not counted in tools/list, so the tools/list ceiling is unchanged.

## Evidence

- HEAD `9617b31`: `src/host/server.ts` constructs `new McpServer({ name: SERVER_NAME, version: SERVER_VERSION })` with no `instructions` option; the initialize result has none. Design `ai_docs/design/2026-09-21-tsc-mcp-design.md:52` says the server instructions name ast-grep. MCP surface audit 2026-09-24 (`ai_docs/audits/20260924-0812/report.md`).

## Context

Split from `surface-copy-gaps` (its bullet 1) by backlog-remediate 20260924; the param-description half is `surface-param-descriptions`.

# C7 — MCP best-practice verdicts

Rubric `~/.claude/prompts/mcp-bpa-rubric.md` (spec_revision 2026-07-28, last_verified 2026-09-24, 57 rules). Gate `ai_docs/audits/20261205-0003/_bpa_gate.json`: `fresh`. Era: **legacy** (single-era): `server/discover` → `-32601` before and after `initialize`; `initialize` negotiates `2025-11-25` (`ai_docs/audits/20261205-0003/raw/c7.json`). Modern-only rules are `n-a` with an `era:` reason.

Evidence root: `ai_docs/audits/20261205-0003/` (`raw/c7.json` = protocol probes, `raw/c7b.json` = EOF + cancel trials, `raw/c7c.txt` = confinement + TS 7 refusal, `raw/inventory.json` = initialize/tools/list, `raw/battery.txt`, `raw/battery2.txt` = C1 calls).

| id | verdict | evidence |
|---|---|---|
| BP-P-01 | n-a | era: modern-only rule; server is legacy-only, `server/discover` → -32601 (`ai_docs/audits/20261205-0003/raw/c7.json`) |
| BP-P-02 | n-a | era: modern-only rule; legacy-only server |
| BP-P-03 | n-a | era: modern-only rule; legacy-only server |
| BP-P-04 | n-a | era: modern-only rule; legacy-only server |
| BP-P-05 | n-a | era: modern-only rule; legacy-only server |
| BP-P-06 | n-a | era: modern-only rule; legacy-only server |
| BP-P-07 | n-a | era: modern-only rule; legacy-only server |
| BP-P-08 | n-a | era: modern-only rule; legacy-only server |
| BP-P-09 | n-a | era: modern-only rule; legacy-only server |
| BP-P-13 | pass | src/core/error-codes.ts:1 application codes are string tags (`[SymbolNotOnLine]`), no numeric JSON-RPC code is defined; observed numeric codes are SDK `-32601`/`-32603` (`ai_docs/audits/20261205-0003/raw/c7.json`) |
| BP-P-10 | n-a | era: modern-only rule; legacy-only server (also no elicitation or sampling path exists) |
| BP-P-11 | fail | ai_docs/audits/20261205-0003/raw/c7.json negotiates 2025-11-25 only (`2026-07-28` request answers `2025-11-25`), `server/discover` -32601. The SDK release that adds modern support exists and is stable: `@modelcontextprotocol/server` 2.4.0 ("v2 … implementing the 2026-07-28 MCP spec", npm, modified 2026-10-23). `package.json:43` pins `@modelcontextprotocol/sdk` ^1.30.0 (latest 1.x is 1.32.2) |
| BP-P-12 | n-a | era: modern-only rule; legacy-only server |
| BP-L-01 | n-a | n-a when the server is single-era: legacy-only, `server/discover` → -32601 (`ai_docs/audits/20261205-0003/raw/c7.json`) |
| BP-T-01 | pass | ai_docs/audits/20261205-0003/raw/c7.json `schemaCheck`: 24 names, all match `[A-Za-z0-9_.-]{1,128}`, `unique: true` |
| BP-T-02 | pass | ai_docs/audits/20261205-0003/raw/c7.json `listOrderStable: true` (3 calls × 2 processes + after a preview/apply/revert) |
| BP-T-03 | pass | ai_docs/audits/20261205-0003/raw/c7.json `invalidSchemas: []`: all 24 `inputSchema` compile under Ajv 2020, `type: object` |
| BP-T-04 | fail | src/tools/server-info.ts:21, `src/tools/workspace.ts:20`: `server_info` and `workspace_list` ship `{"type":"object","properties":{}}` with no `additionalProperties:false` (`ai_docs/audits/20261205-0003/raw/c7.json` `noArg`) |
| BP-T-05 | pass | ai_docs/audits/20261205-0003/raw/c7.json no tool declares `outputSchema` (`ai_docs/audits/20261205-0003/raw/c7.json` `outSchemas: []`), so the conformance condition is vacuous |
| BP-T-06 | pass | ai_docs/audits/20261205-0003/raw/c7.json no tool returns `structuredContent` (`ai_docs/audits/20261205-0003/raw/c7.json` `structuredContentSeen: false`); every result is one JSON text block |
| BP-T-07 | fail | src/host/server.ts:99 unknown tool returns an `isError` result, not `-32602` (`ai_docs/audits/20261205-0003/raw/c7.json` `callUnknown`); a `tools/call` with no `name` or a non-object `arguments` returns `-32603` carrying a raw zod issue dump (`callNoName`, `callArgsString`) |
| BP-T-08 | pass | src/host/server.ts:101 rejects unknown keys, then zod-parses types and ranges (`ai_docs/audits/20261205-0003/raw/battery.txt` lines 44-100: 0, 1.5, null, long, unicode, traversal inputs all refused with a named error, no crash) |
| BP-T-09 | n-a | n-a when single-user local stdio: stdio-only server spawned per client, no multi-tenant exposure (rubric exemption) |
| BP-T-10 | n-a | n-a when no `x-mcp-header` is used: none in any schema (`ai_docs/audits/20261205-0003/raw/c7.json` `xmcp: []`) |
| BP-T-11 | fail | src/core/workspace-registry.ts:62 `workspaceId` is `ws_${++seq}` (sequential, guessable); `Unknown workspaceId: ws_1. Loaded: none` (`src/core/workspace-registry.ts:41`) does not tell the model to call `workspace_load` again. `editId` is `randomUUID()` (`src/compiler/edits.ts:143`) and its expiry error says to re-run `rename_preview`, which is correct (`ai_docs/audits/20261205-0003/raw/battery.txt` line 124) |
| BP-T-12 | pass | ai_docs/audits/20261205-0003/raw/inventory.json `tools.listChanged:true` is the SDK default; the tool set is fixed at process start (`src/tools/catalog.ts`, `TS_MCP_READONLY` read once), so no change event is ever due and none is emitted (`raw/c7.json` `callsNotes: []`) |
| BP-T-13 | n-a | n-a when no list paginates: `tools/list` has no `nextCursor` (`ai_docs/audits/20261205-0003/raw/c7.json` `nextCursor: null`); `cursor:"garbage"` is ignored |
| BP-T-14 | n-a | n-a when the server never emits progress: `progressToken` on a 14 s call produced no notification (`ai_docs/audits/20261205-0003/raw/c7.json` `progressNotes: []`) |
| BP-T-15 | pass | ai_docs/audits/20261205-0003/raw/c7.json `cancelCallResult`: after `notifications/cancelled` the cancelled request never got a response; bogus, string and empty cancel ids did not error and the server stayed usable (`afterCancelAlive`, `afterLateCancelAlive`); stdout stayed clean JSON (`nonJsonStdout: []`) |
| BP-T-16 | fail | src/host/server.ts:96 the handler ignores `extra.signal`; no cancel plumbing exists in `src/` (rg `signal\|cancel` → comments only). A cancelled cold `workspace_diagnostics` keeps the worker busy: a follow-up `workspace_status` took 4275 ms after cancel vs 2858 ms uncancelled, and the work ran to completion (`ai_docs/audits/20261205-0003/raw/c7b.json` `cancelTrials`) |
| BP-T-17 | n-a | era: modern-only rule; legacy-only server |
| BP-A-01 | pass | src/tools/catalog.ts 24 tools grouped as workspace lifecycle, reads, rename pipeline; no near-duplicates; chains are by design (`rename_preview` → `apply_with_verify`) (`ai_docs/audits/20261205-0003/raw/inventory.txt`) |
| BP-A-02 | pass | ai_docs/audits/20261205-0003/raw/inventory.txt `workspace_*`, `rename_*`, `revert_*` prefixes; read tools share no service/resource overlap that needs a prefix |
| BP-A-03 | pass | ai_docs/audits/20261205-0003/raw/battery.txt results carry workspace-relative paths, names, kinds and the source line next to every opaque `editId`/`workspaceId` |
| BP-A-04 | pass | ai_docs/audits/20261205-0003/raw/bigperf-timings.txt default responses on the 583-file copy are ≤ 21.8 KB (`rename_preview`), `symbol_search` default 4 KB, all carry `total`/`truncated`. Only an explicit `cap:5000` passes 25k tokens (`symbol_search "a"` 112 KB); that unbounded `cap` is tracked by the open row `cap-upper-bound` |
| BP-A-05 | fail | ai_docs/audits/20261205-0003/raw/battery.txt lines 98-99, 128: `Error: Nothing to revert.` and `Error: No applied edit with sequence 99` name no input, shape or next step; `Tool nope_tool not found` names no valid tool (`raw/c7.json` `callUnknown`). Tracked for the first two by open row `host-error-codes` |
| BP-A-06 | pass | ai_docs/audits/20261205-0003/raw/inventory.txt every parameter of all 24 tools has a description (`undescribed=` empty for each row); names are unambiguous (`workspaceId`, `editId`, `newName`) |
| BP-A-07 | pass | src/host/server.ts:67, `AGENTS.md` tool surface: `TS_MCP_READONLY=1` hides the 4 writers (20 tools, `ai_docs/audits/20261205-0003/raw/battery2.txt` `ro rename_apply (hidden)`) |
| BP-A-08 | pass | src/tools/server-info.ts `SERVER_INSTRUCTIONS`: states ABSOLUTE tsconfig path, workspaceId rule, preview → apply → revert order; matches the prerequisites seen in C1 (`ai_docs/audits/20261205-0003/raw/inventory.txt`) |
| BP-S-01 | n-a | n-a when stdio without auth: stdio only, no auth middleware (`src/host/server.ts:125`) |
| BP-S-02 | n-a | n-a unless the server proxies a third-party OAuth API: it does not |
| BP-S-03 | pass | src/compiler/edits.ts:143 `editId` is `randomUUID()` (CSPRNG); handles are keys into per-process tables and nothing authenticates by them (stdio, one principal). The sequential `workspaceId` residual is filed under BP-T-11 |
| BP-S-04 | pass | src/host/server.ts:125 `StdioServerTransport` only; no HTTP listener exists |
| BP-S-05 | n-a | n-a when there is no OAuth: none |
| BP-S-06 | n-a | n-a when the server never validates caller-supplied schemas: tool inputs are validated against server-side zod only |
| BP-S-07 | pass | ai_docs/audits/20261205-0003/raw/c7c.txt file outside every loaded program (`../outside/secret.txt`, the repo's own `src/host/cli.ts`) → `NoOwner`; rename through a junction and a tsconfig including a sibling outside dir edited only in-root files and left the outside file byte-identical (`OUTSIDE FILE CHANGED … false`); writes are confined by `src/host/file-writer.ts` |
| BP-S-08 | pass | ai_docs/audits/20261205-0003/raw/c7.json `canaryLeak: false`: canary values in `GITHUB_PERSONAL_ACCESS_TOKEN`/`TSC_AUDIT_API_KEY` appear in no result, notification or stderr; stderr was empty |
| BP-X-01 | pass | ai_docs/audits/20261205-0003/raw/c7.json `nonJsonStdout: []`: every stdout line parsed as JSON-RPC across all runs; stderr empty |
| BP-X-02 | n-a | era: modern-only rule; legacy-only server |
| BP-X-03 | fail | src/host/server.ts:116 `main()` handles SIGINT/SIGTERM only; nothing listens for stdin end. With one loaded workspace the host was still alive 15 s after stdin EOF and its worker with it (`ai_docs/audits/20261205-0003/raw/c7b.json` `withWorkspace`); with no workspace it exited in 13 ms |
| BP-X-04 | n-a | era: modern-only rule; legacy-only server (also stdio-only) |
| BP-X-05 | n-a | era: modern-only rule; legacy-only server (also stdio-only) |
| BP-D-01 | pass | src/host/server.ts no roots, sampling, logging, DCR, `includeContext` or HTTP+SSE use; capabilities are `{tools:{listChanged:true}}` only (`ai_docs/audits/20261205-0003/raw/inventory.json`) |
| BP-D-02 | n-a | era: modern-only rule; legacy-only server |
| BP-R-01 | n-a | era: modern-only rule; legacy-only server (also no resources capability: `resources/read` → -32601) |
| BP-M-01 | n-a | n-a when absent: no `manifest.json` in the repo |
| BP-M-02 | n-a | n-a when there is no manifest: none |

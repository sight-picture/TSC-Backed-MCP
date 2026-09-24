# MCP surface audit — TSC-Backed-MCP — 20260924-0812

| field | value |
|---|---|
| server | `tsc-backed-mcp` 0.1.0 · TypeScript/Node 24 · MCP SDK 1.30.0 · stdio · protocol 2025-06-18 |
| profiles | full (24 tools) · readonly (20 tools) |
| depth / backlog | deep / apply |
| pin | HEAD `ea585a8`, fresh scratch build. **The repo's `dist/` (the registered server) is stale vs HEAD** |
| workspaces | fixture copies (TS 5.9.3), synthetic TS 7 and broken-tsconfig trees, a full-size TradeWise frontend copy (553 files, TS 6.0.3). All hashes unchanged at the end |
| harness | `harness/*.mjs.txt` (raw JSON-RPC over stdio); captures in `raw/` (local paths sanitized; strings >2000 chars truncated; full-size-copy bodies omitted because they are TradeWise source, so `raw/bigperf.txt` keeps timings and sizes only) |
| prior MCP audits | none under `ai_docs/audits/`; deduped against the backlog, including the `field-test-20260924` rows |

## What is solid

- The mutation lifecycle is exact. Preview writes nothing. Apply changes exactly the previewed files. Revert and revert-by-sequence are byte-identical. A drifted file is refused (`PreconditionDriftError`). `apply_with_verify` auto-reverts a rename that adds a diagnostic. A consumed or foreign editId is refused with a reason.
- Error contract: schema violations are `-32602` naming the field. Worker errors carry `[Code]` and actionable text (`SymbolNotOnLine` lists the tokens on the line; `LineOutOfRange`, `InvalidIdentifier`, `TsResolution`, `InvalidTsconfig`).
- Read-only profile hides every writer; the hidden tools are not callable.
- Multi-project solution, path aliases, import-only files, worker-crash recovery and 12-way concurrency all behave as documented. Reads are idempotent.
- Performance: nothing over 30 s. Worst is cold `workspace_diagnostics` over 554 files at 9.5 s; warm is 49 ms.

## Findings

| sev | check | finding | anchor | row |
|---|---|---|---|---|
| Medium | C1/C3 | A keyword `text` re-targets to the neighbouring symbol: `rename_preview {text:"export"}` stages a rename of `use`; `symbol_info {text:"function"}` → `name:"function"` | `src/core/position.ts:163`, `src/worker/handlers/symbols.ts:72` | `position-keyword-retarget` (new) |
| Medium | C4 | Unknown/misspelled args are silently stripped: `filter:"writes"` → unfiltered success | `src/host/server.ts:27` | `tool-input-unknown-keys` (new) |
| Medium | C1 | A nonexistent file → `NoOwner` (misattributed); `project_diagnostics files:[missing]` → success + `unchecked` | `src/worker/context.ts:148`, `src/worker/handlers/diagnostics.ts:178` | `missing-file-reported-as-noowner` (new) |
| Medium | C6 | `includeDeclarations` never reaches node_modules or default-lib (`useState`/`Array`/`Promise` → 0) | `src/worker/handlers/symbols.ts:124` | `symbol-search-library-declarations` (existing; raised Low→Medium, noted) |
| Medium | pin | Registered `typescript` server runs a `dist/` older than HEAD | `dist/` | none: operator runs `npm run build` |
| Low | C1 | Same-name rename stages a no-op editId | `src/compiler/edits.ts:71` | `rename-same-name-noop` (new) |
| Low | C3/C6 | No initialize `instructions` (design promises an ast-grep route); 5 undescribed params; stale `revert.ts:4` comment | `src/host/server.ts:21`, `src/tools/revert.ts:4` | `surface-copy-gaps` (new) |
| Low | C3 | `symbol_search` "substring" claim is wrong (TypeScript matches only at word starts) | `src/tools/symbol-search.ts:10` | `symbol-search-substring-claim` (new) |
| Low | C1 | Host errors (`Nothing to revert`, unknown sequence, dead worker) have no `[Code]` | `src/host/edit-store.ts:330`, `src/host/runtime.ts:339` | `host-error-codes` (new) |
| Low | C4 | Wire `tools/list` 23938 B > 23800 ceiling; guard measures a proxy | `test/structural/read-surface.test.ts:14` | `tools-list-schema-dedup` (existing, noted) |
| Low | C1 | 100 KB `text` echoed in the error | `src/core/position.ts:179` | `position-text-echo-unbounded` (existing, reconfirmed) |
| Low | C1 | Writer results use absolute paths | `src/host/apply.ts` | `writer-results-agent-shape` (existing, reconfirmed) |
| Low | C4 | `openWorldHint`/`idempotentHint` unset | `src/host/server.ts:28` | `tool-annotation-hints-incomplete` (existing, noted) |
| Low | C1 | `get_syntax_tree` max cap → 326 KB response | `src/tools/get-syntax-tree.ts` | `cap-upper-bound` (existing, noted) |
| Info | C6 | `listChanged:true` is an SDK default; unknown tool → `isError` rather than -32602 (SDK); no `outputSchema` (the `tools/list` budget makes it a net loss) | — | — |

## Per-check summary

| check | file | result |
|---|---|---|
| inventory | `01_inventory_mcp.md` | 24/20 tools; no resources/prompts |
| C1 tools | `02_mcp_tools.md` | all respond; 4 new defects |
| C2 resources | `03_mcp_resources.md` | N/A |
| C3 prompts & copy | `04_mcp_prompts.md` | no prompts; 3 copy gaps |
| C4 schemas | `05_mcp_schemas.md` | unknown-key stripping; budget breach |
| C5 manifest | `06_mcp_manifest.md` | N/A (no MCPB manifest) |
| C6 parity | `07_mcp_parity.md` | instructions promise unmet; stale deployed build |

## Backlog

`backlog=apply`: 7 rows added via `backlog.mjs add`, 5 existing rows noted, and 1 row reprioritized (`symbol-search-library-declarations` Low→Medium). Post-write lint: 0 ERROR, 0 WARN. The stale `dist/` is an operator action (`npm run build`, then restart the `typescript` MCP server), not a row. Nothing was committed; the evidence and rows are left for the operator (or `/ship`).

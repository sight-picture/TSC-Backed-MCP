# Surfaces — MCP surface audit 20260924-0812

| field | value |
|---|---|
| server id | `tsc-backed-mcp` (registered user-scope as `typescript`) |
| version | `0.1.0` (`src/tools/server-info.ts`) |
| stack | TypeScript / Node 24.19.0, `@modelcontextprotocol/sdk` 1.30.0, zod 4 |
| transport | stdio, newline-delimited JSON-RPC; negotiated protocol `2025-06-18` |
| profiles | `full` (24 tools) · `readonly` (`TS_MCP_READONLY=1`, 20 tools) |
| launch (audited) | `node <scratch>/build/host/cli.js` with `TS_MCP_STATE_DIR=<scratch>/state` |
| pin | commit `ea585a88f13050d628722f8eba4700182e34f012` (HEAD, clean tree); built with `npx tsc -p tsconfig.json --outDir <scratch>/build` |
| pin drift | **The checked-in `dist/` is STALE vs HEAD**: `diff -rq` differs in `compiler/{edits,project,snapshot-host}.js`, `core/{ownership,results}.js`, and `compiler/config-inputs.js` is missing. The registered `typescript` server runs `dist/host/cli.js`, so it runs pre-#57/#58 code. Run `npm run build` to fix. The audit did not rebuild the repo's `dist/`. |
| capabilities | `{tools:{listChanged:true}}`; no `resources`, `prompts` or `logging`; no `instructions` |

## Workspaces (disposable)

| workspace | source | TS | use |
|---|---|---|---|
| `<scratch>/ws/{oop,solution,imports,flat,libs}` | copies of `test/fixtures/*` + a copied `typescript@5.9.3` | 5.9.3 | correctness battery, mutations |
| `<scratch>/ws/broken` | synthetic (unparseable tsconfig) | 5.9.3 | refusal path |
| `<scratch>/ts7ws` | synthetic, junctioned to the repo's TS 7 | 7.0.2 | version refusal |
| `<scratch>/big/frontend` | copy of `TradeWise/frontend` (553 TS/TSX files), `node_modules` junctioned | 6.0.3 | timing + response size |

Hash checks: fixture tree unchanged after the read phase and after all mutations were reverted (`TOTAL vs START: []`). TradeWise copy unchanged (`CHANGED: []`).

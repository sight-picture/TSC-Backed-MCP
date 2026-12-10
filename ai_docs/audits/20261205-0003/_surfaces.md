# Surfaces — MCP surface audit 20261205-0003

| field | value |
|---|---|
| server id | `tsc-backed-mcp` (registered user-scope as `typescript`) |
| version | `0.1.0` (`src/tools/server-info.ts`) |
| stack | TypeScript / Node 26.14.0 (engines `>=24`), `@modelcontextprotocol/sdk` 1.30.0 (`package.json:43`), zod 4 |
| transport | stdio, newline-delimited JSON-RPC; negotiated protocol `2025-11-25` (legacy handshake) |
| era | **legacy, single-era**: `server/discover` with modern `_meta` → `-32601` before and after `initialize`; a `2026-07-28` `initialize` is answered `2025-11-25` |
| profiles | `full` (24 tools) · `readonly` (`TS_MCP_READONLY=1`, 20 tools) |
| launch (audited) | `node D:/TSC-Backed-MCP/dist/host/cli.js`, `TS_MCP_STATE_DIR=<scratch>/state` |
| pin | HEAD `feff2bc8f384e8f47efe46b01ca7a9828cd4635a`, clean tree. A scratch `tsc --outDir` build of HEAD is byte-identical to the checked-in `dist/` (`diff -rq` empty), so the registered server runs HEAD (the stale-`dist/` pin drift of the prior audit is gone) |
| capabilities | `{tools:{listChanged:true}}`; no resources, prompts or logging; `instructions` present (4 lines) |
| cross-check harness | MCP Inspector cross-check NOT run (did not probe for an installed copy); the raw harness is the only list source, so a list-disagreement check is uncovered |
| prior audit | `ai_docs/audits/20260924-0812/` (HEAD `ea585a8`), predates the C7 rubric |

## Workspaces (disposable)

| workspace | source | TS | use |
|---|---|---|---|
| `<scratch>/ws/{oop,solution,imports,flat,libs}` | copies of `test/fixtures/*` + a copied `typescript@5.9.3` | 5.9.3 | correctness battery, mutations |
| `<scratch>/ws/broken`, `<scratch>/nots` | synthetic (unparseable tsconfig, no typescript) | — | refusal paths |
| `<scratch>/ts7ws` | synthetic, junction to the repo's TS 7 `node_modules` | 7.0.2 | version refusal (`raw/c7c.txt`) |
| `<scratch>/conf/{root,root2,outside}` | synthetic: junction `src/link → outside`; tsconfig including `../outside/*.ts` | 5.9.3 | BP-S-07 confinement |
| `<scratch>/big/frontend` | copy of a private 583-file Next.js frontend, `node_modules` junctioned | 6.0.3 | timing + response size |

Hash checks: fixture tree unchanged after the read phase and after every mutation was reverted (`TOTAL vs START: []`, `raw/battery.txt`); the big copy unchanged (`CHANGED: []`, `raw/bigperf-timings.txt` source run). The `conf/outside` file was byte-identical after both rename applies (`raw/c7c.txt`). The real checkout was never a workspace.

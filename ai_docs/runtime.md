# Runtime
<!-- purpose: Build/test/run/lint commands, versions, env vars, CI summary. Points at AGENTS.md for gate durations/hooks. -->

## Versions

| Component | Version | Notes |
|---|---|---|
| Node.js runtime | see `package.json` `type: module` (ESM) | |
| Build compiler | `typescript` `^7.0.2` (native Go port, no JS API) | root `devDependencies`; build-only, never bundled for workspace analysis |
| Analysis compiler | resolved per-workspace, range `>=5.6.0 <7.0.0` | `src/compiler/resolve-typescript.ts`; each workspace analyzed with **its own** `typescript`, never the root's |
| Test runner | `vitest` `^5.0.1` | |
| MCP SDK | `@modelcontextprotocol/sdk` `^1.30.0` | |

## Commands

The canonical runner is `npm` (see `package.json` `scripts`) — this repo has no `justfile`/`Makefile`/`Taskfile`.

| Task | Command |
|---|---|
| Build | `npm run build` (`prebuild` = `scripts/clean-dist.mjs` empties `dist/` first, so no stale output survives; emits `dist/`) |
| Git hooks | `npm install` runs `prepare` (`scripts/install-hooks.mjs`), which sets `core.hooksPath=.githooks`; `.githooks/post-merge` rebuilds `dist/` when a merge/pull changes build inputs |
| Typecheck (src + test) | `npm run typecheck` |
| Test (full suite) | `npm test` (= `npx vitest run`) |
| Test (watch) | `npm run test:watch` |
| Install TS version-matrix compilers | `npm run matrix:install` (idempotent; also run by the vitest global setup) |
| Run the server | `node dist/host/cli.js` (stdio MCP transport) |

No `lint` script exists in `package.json` — `npm run typecheck` is the sole static-check gate.

## How to run locally

1. `npm install`
2. `npm run build`
3. `node dist/host/cli.js` — starts the stdio MCP server. Point an MCP client at this process; call `workspace_load` with an **absolute** tsconfig path before any workspace-scoped tool.

## Env vars / config

| Var | Effect |
|---|---|
| `TS_MCP_READONLY=1` | Hides every writer tool from `tools/list`; `*_apply`/`revert_*` refuse before touching disk (`src/tools/catalog.ts`, `src/host/apply.ts`, `src/host/file-writer.ts`) |
| `TSC_MCP_SMOKE_ALLOW_MISSING=1` | `test/smoke/` reads real repos under `C:/Code-Repo/`; set this to skip a smoke test whose target repo is absent instead of failing loudly |

## CI pipeline

| Item | Value |
|---|---|
| Workflow | `.github/workflows/ci.yml`, one job `gate` (the check to mark required in branch protection) |
| Triggers | `pull_request` → main, `push` → main; in-flight PR runs cancelled on a new push |
| Runner | `windows-latest` only: 4 tests assume win32 semantics (POSIX leg tracked as backlog `ci-posix-leg`) |
| Steps | long-form `TEMP`, `actions/checkout@v7`, `actions/setup-node@v7` (Node 24, npm cache), `npm ci`, `npm run typecheck`, `npm test` (globalSetup builds `dist/`) |
| Env | `TSC_MCP_SMOKE_ALLOW_MISSING=1` (no sibling repos on the runner) |
| Duration | ~11 min (median successful PR run) |
| Updates | `.github/dependabot.yml` bumps action versions monthly (npm deps stay manual: the TS build/analysis versions are pinned on purpose) |

Local equivalent: `AGENTS.md` §Validation runtime.

## Gate durations, timeouts, hooks

Live in `../AGENTS.md` §Validation runtime — read that table before running a gate and size any Bash timeout from it. Not duplicated here.

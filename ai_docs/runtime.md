# Runtime
<!-- purpose: Build/test/run/lint commands, versions, env vars, CI summary. Points at AGENTS.md for gate durations/hooks. -->

## Versions

| Component | Version | Notes |
|---|---|---|
| Node.js runtime | see `package.json` `type: module` (ESM) | |
| Build compiler | `typescript` `^7.0.2` (native Go port, no JS API) | root `devDependencies`; build-only, never bundled for workspace analysis |
| Analysis compiler | resolved per-workspace, range `>=5.6.0 <7.0.0` | `src/compiler/resolve-typescript.ts`; each workspace analyzed with **its own** `typescript`, never the root's |
| Test runner | `vitest` `^5.0.1` | |
| MCP SDK | `@modelcontextprotocol/sdk` | Dependency range in `package.json`, resolved version in `package-lock.json` |

## Commands

The canonical commands remain the `npm` scripts in `package.json`. On the shared Windows dev host, `just machine-validate` admits the CI-equivalent `typecheck` + full test suite through the global gate; `just machine-validate build` admits the existing build command.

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
| `TS_MCP_MAX_MATERIALIZED_PROJECTS=<n>` | Per-worker cap on materialized LanguageServices (default 32; non-positive-integer = `workspace_load` fails). Over the cap, the least-recently-used unpinned project is evicted at a request boundary; projects behind staged editIds are pinned; pending replies remain protected by scoped sequence snapshots (`src/worker/context.ts` `enforceCap`) |
| `TS_MCP_WORKER_MAX_OLD_SPACE_MB=<n>` | Heap limit (MB) each forked worker runs with, passed as `--max-old-space-size` in `fork`'s `execArgv` (default 4096; non-positive-integer = `workspace_load` fails with `InvalidWorkerHeapLimitError`, no worker forked). A worker over the limit dies alone; its workspace unloads (`src/host/supervisor.ts` `parseWorkerMaxOldSpaceMb`) |
| `TSC_MCP_SMOKE_ALLOW_MISSING=1` | Smoke lane (`npm run test:smoke`) only: `test/smoke/` reads real repos under `D:/`; set this to skip a smoke test whose target repo is absent instead of failing loudly |
| `TSC_MCP_SMOKE_APPLY=1` | Smoke lane only: opts in to `test/smoke/worktree-apply.test.ts` (layer 5: rename, code fix, fix all, add import, refactor, extract method, extract variable, format document, format range and both import-cleanup preview → apply → revert operations on TradeWise in one disposable worktree; local duration depends on the real workspace). Unset = skipped. `npm test` and CI never run `test/smoke/`. Local, single-run use only: it inspects normal hooks, guards tracked write targets outside dependency grafts, uses private undo state, verifies primary HEAD/status/full registrations/dependency bytes and removes only its exact owned registration. Removal refusal retains checkout/evidence. The same file includes an always-selected synthetic removal-refusal witness; no primary locks or hook bypass |

## CI pipeline

| Item | Value |
|---|---|
| Workflow | `.github/workflows/ci.yml`: `changes` (ubuntu, ~10 s) classifies the diff → `test` matrix (`windows-latest`, `ubuntu-latest`, `macos-latest`, `fail-fast: false`) runs the suite → `gate` (ubuntu, the REQUIRED check via the `main` ruleset) decides |
| Docs-only classification | A successful pull request classification proves docs-only when every raw path from `git diff -z --no-renames --name-only` matches the rule for names under `ai_docs/` or ending in `.md` at any depth. CI skips the `test` matrix for that result, and the required `gate` still runs and succeeds. A nonmatching path takes the matrix path. The gate also requires a successful matrix for an unknown or empty diff or a failed `changes` job. Production code and tests must not read documentation. |
| Ruleset | `main`: PR required, squash only, 0 approvals, required check `gate` (branches need not be up to date) |
| Triggers | `pull_request` → main and `workflow_dispatch` (always runs the full matrix without computing a diff); no `push` → main run (operator decision 2026-11-09: a squash merge re-tested the tree the PR run had already proved, on 2x-billed Windows minutes); in-flight PR runs cancelled on a new push |
| Runner | `windows-latest` (ship platform: case-folding paths, rename-over-read-only) + `ubuntu-latest` (POSIX: case-sensitive paths, directory-governed writes) + `macos-latest` (Darwin realpath and default filesystem behavior). Platform-specific tests pair `it.skipIf(win32)` / `it.skipIf(!win32)` twins |
| Steps | per leg: long-form `TEMP` (Windows only), `actions/checkout@v7`, `actions/setup-node@v7` (Node 24, npm cache), `npm ci`, `npm run typecheck`, `npm test` (globalSetup builds `dist/`) |
| Smoke | `test/smoke/` is excluded from `npm test`, so CI never reads sibling repos (none exist on a runner); it runs locally via `npm run test:smoke` |
| Duration | measured on PR #67: windows leg ~11 min (suite 618 s), ubuntu leg ~7.5 min (suite 444 s on the 4-vCPU runner); legs run in parallel, so wall-clock ≈ the windows leg; `timeout-minutes: 25`; a docs-only run ~15 s |
| Updates | `.github/dependabot.yml` bumps action versions monthly (npm deps stay manual: the TS build/analysis versions are pinned on purpose) |

Local equivalent: `AGENTS.md` §Validation runtime.

## Gate durations, timeouts, hooks

Live in `../AGENTS.md` §Validation runtime — read that table before running a gate and size any Bash timeout from it. Not duplicated here.

# Agent Guidelines

TSC-Backed-MCP is a public Node.js / TypeScript semantic-analysis and refactoring MCP server that analyses every workspace with **its own** `typescript` (5.6–6.x, never a bundled copy) in one forked worker process per workspace. It exposes 24 tools, covering the 13-tool spine and the S1 read surface. See `ai_docs/design/2026-09-23-s1-read-surface-design.md` for slices S2–S5. Run **Session Start (Required)** before any task, then follow the rule sources below. Global rules live in `~/.claude/CLAUDE.md` and its Codex and Grok mirrors.

## Standing Engineering Directives

Restated verbatim from `~/.claude/CLAUDE.md` for agents that run without the global layer (cloud sessions, hosted agents). Do not summarize, drop, or alter these eight lines; their sub-clauses (forbidden moves, routing, change-set rule, not-evidence list) live only in the global file and outrank anything below.

1. **Correct fix > quick or cheap fix.** When a quick or cheap fix and a correct fix are both viable, ship the correct one — root cause, not symptom. Cost never decides: diff size, any budget (files, tokens, turns, wall-clock), CI or landing pressure, and model tier are never reasons for the lesser fix. No plan, brief, row, rubric or reviewer severity can authorize a lesser fix; only the operator can, one item and PR head at a time, and "ship it" or "get it green" authorize the correct fix, not a lesser one.
2. **Optimize for AI consumption by default.** Nearly every document in these repos is AI-facing (`AGENTS.md`, `CLAUDE.md`, `.github/copilot-instructions.md`, `.github/prompts/**`, `ai_docs/**`, planning/runtime/audit docs): write them as machine input — tables over prose, structured data over paragraphs, pointers over duplication, short imperative sentences over narrative. Human-facing files (`README.md` landing pages, `docs/**`) get human prose. The density rules are doc-audit `STANDARD.md` §Quality Rules.
3. **Bad code is never silent.** When you observe bad code — in the file you were sent to edit, an adjacent file opened for context, an import target, a test, anything you read solving the task — call it out in your response and recommend a backlog row sized per doc-audit `STANDARD.md`. Editing a bad section does not absolve flagging it.
4. **Private repos accept breaking changes.** For private repos, breaking changes and large refactors are the standing default when pursuing #1 or #3 — rip it out, don't band-aid to avoid churn, even at the cost of a temporarily non-functional app. An external consumer is a published package/marketplace artifact or a third party, never another owned repo, a database the repo owns, or an internal seam (you own both ends; break one and you own the ticket). Which repos are public or in contract-care (ADR + migration note) is the **Repo posture** table in `~/.claude/CLAUDE.md`; only publication, or an operator decision recorded there, flips a repo.
5. **Never assume prior agent work is correct — re-derive, don't inherit.** Work product from any previous session — code, docs, skills, prompts, backlog rows, plans, audit findings, anything labeled done/verified/shipped — is a claim to check against current ground truth: read the actual code, re-run the reasoning, confirm cited paths/symbols/versions still resolve. Never take a commit message, comment, or doc's say-so as proof.
6. **Smallest *complete* change wins.** Correct ≠ maximal: #1 and #4 license root-cause fixes and breaking changes; they do not mandate gold-plating. Complete = the root cause + every instance of the same defect mechanism (same function, shared helper, or copy — found by probing the construct with references/grep and listed with `file:line`) + every defect your own diff introduces or exposes (duplication, weak or missing test, untested new branch, stale comment, suppression, shim, a new test that fails on a real bug). Measure against the root cause — not diff size, and not acceptance text that may encode the symptom.
7. **Verify your own work before declaring done.** Don't claim done/fixed/passing without evidence you generated THIS session — ran the test, read the output, exercised the path; "it should work" is not verification. Calibrate depth to blast radius. Can't verify (no runner, can't drive the UI)? Say so explicitly — never imply success you didn't observe.
8. **No secrets in code.** NEVER introduce, hardcode, echo, log, or commit a credential, key, token, or secret — they live in env vars / user-secrets / a vault, not source. Intentionally committed dev-only non-secrets (e.g. TradeWise's compose creds) are fine once you confirm they are truly non-secret. An EXISTING hardcoded secret is flagged per #3; this rule forbids *introducing* one.

## Canonical Rule Sources

- Design (binding authority): `ai_docs/design/2026-09-21-tsc-mcp-design.md`
- Agent-facing tool conventions (S1): `ai_docs/design/2026-09-23-s1-read-surface-design.md`
- Workflow and collaboration: `ai_docs/workflow.md`
- Build/run/test commands: `ai_docs/runtime.md`
- Open work / backlog rules: `ai_docs/backlog.md` (see **Agent contract** in that file)
- Doc index: `ai_docs/README.md` routes to every other agent doc by task
- CI: `.github/workflows/ci.yml` (summary in `ai_docs/runtime.md` §CI pipeline). Not yet present: `.github/copilot-instructions.md`, `CI_POLICY.md`

## Session Start (Required)

At the start of every new session, read these before doing work:

1. `ai_docs/design/2026-09-21-tsc-mcp-design.md`
2. `ai_docs/backlog.md`

## Conflict Precedence

The Standing Engineering Directives govern this chain, and repo documents are claims to verify (global rule). Between this repo's files:

- Spec (design doc) governs intent; code on the branch governs behavior wherever it postdates the spec.
- For build/run details, follow **Commands** and **Validation runtime** below.

## Breaking-change posture

**Public repo** (`repo_class: public`), contract-care. Record breaking changes in an ADR under `docs/adr/` and include a migration note in `CHANGELOG.md`. Respect SemVer and deprecation cycles.

## Validation runtime

Measured cost and wiring of every validation gate. Read a gate's row before running it, and size the Bash timeout from it. On the shared Windows dev host every gate runs through the machine-wide validation gate (global Environment rule); `just machine-validate [recipe]` is this repo's entry where it exists.

| gate | command | typical duration (measured 2026-09-21) | Bash timeout / background | hooks | CI-equivalent filter | regen companions | flake registry | parallelSafe |
|---|---|---|---|---|---|---|---|---|
| typecheck (src + test) | `npm run typecheck` | 4 s | default | — | — | — | — | true |
| full suite | `npx vitest run` (= `npm test`; excludes `test/smoke/`) | 20 s (builds `dist/`, installs the TS matrix trees on first run — needs network once — forks real workers) | default; first run after a clean clone ~1 min | — | CI runs exactly this | `test/matrix/ts-*/` and `test/fixtures/node_modules/` are gitignored installs | none known-flaky (2026-09-24 fixed at root: refresh-cost race, packaging pack budget, smoke moved to its own lane, prior-run scratch purged by setup); open investigation: row `test-scratch-leak-trigger` — on a `[global-setup] purged` warning keep the previous run's full log | false (shares `dist/` and the matrix trees) |
| real-repo smoke | `npm run test:smoke` (`vitest.smoke.config.ts`, `test/smoke/` only) | 221 s measured 2026-09-24 on a loaded host (loads the 4 real target repos under `D:/`) | 600000 ms or background; minutes under host load | — | not in CI (no sibling repos on runners) | — | — | false (reads live sibling checkouts; git-status assertion assumes nobody else writes them) |
| structural guards only | `npx vitest run test/structural test/registration.test.ts` | 3 s | default | — | — | — | — | true |

## Commands

| Task | Command |
|---|---|
| Build | `npm run build` (`prebuild` empties `dist/` first; TS 7 native `tsc`; emits `dist/`). Auto-runs after a merge/pull that changes `src/`, `package*.json` or `tsconfig.json` (`.githooks/post-merge`, installed by `npm install`) |
| Typecheck incl. tests | `npm run typecheck` |
| Test | `npx vitest run` |
| Install matrix compilers | `npm run matrix:install` (idempotent; also run by the vitest global setup) |
| Run the server | `node dist/host/cli.js` (stdio MCP) |

## Architecture (one-screen map)

| Layer | Path | Rule |
|---|---|---|
| Host process | `src/host/` | MCP server, `Runtime` (workspace table + one `EditStore`/write-io per workspace), `Supervisor` (forks workers), `apply.ts` (commit/revert lifecycle + worker invalidation), `file-writer.ts` |
| Worker process | `src/worker/` | One per workspace, `child_process.fork` (NOT `worker_threads`: a shared heap would let one OOM kill the host). Loads the workspace's own `typescript`. `context.ts` = shared plumbing; `handlers/{navigation,symbols,hierarchy,diagnostics,structure,edits}.ts` = one registry group per concern (`handlers/queries.ts` = the fan-out/owner query bodies); `handlers.ts` = lifecycle kinds + dispatch |
| Compiler adapter | `src/compiler/` | `resolve-typescript.ts` (range `>=5.6.0 <7.0.0`, probes a constructed LanguageService), `project.ts` (lazy LanguageService per project), `edits.ts` (rename → `EditPreview`), `diagnostic-report.ts`, `reference-roles.ts` (full list: `ai_docs/architecture.md` §Code Map) |
| Pure core | `src/core/` | No compiler import: paths/containment, splice, hashing, caps, diagnostics delta, tsconfig graph, ownership, registry, types, positions (`position.ts`), result envelopes (`results.ts`), `enclosing.ts`, `diagnostics-summary.ts`, `syntax-kind-names.ts`, `request-errors.ts`, `error-codes.ts` |
| Tools | `src/tools/` | One descriptor per tool (`name` + `readOnly` adjacent and literal — the structural guard scans for them); `catalog.ts` lists them; `apply-io.ts` is the only importer of `FileWriter` outside `file-writer.ts` itself |

## Tool surface

Tool names by group (workspace, read, writers) and the invariants each tool keeps, each with the file that enforces it, are in [`ai_docs/tool-surface.md`](ai_docs/tool-surface.md): `TS_MCP_*` environment variables, `workspaceId` rules, preview/apply/undo guarantees, text encoding, project routing and ownership, refresh, position addressing, result shapes, broken-tsconfig handling, the `tools/list` size ceiling. Read it before changing a tool or any of those paths; update the matching row in the same change.

## Known limits

See [Known Gaps](ai_docs/architecture.md#known-gaps).

## Gotchas

- The repo root's own `typescript` is **7.x** (native Go port, no JS API): it is only the build compiler. Fixtures resolve TS 5.9.3 from `test/fixtures/node_modules`; the matrix trees from `test/matrix/ts-<v>/`.
- Per-test workspace copies must live under `test/fixtures/` (or a matrix tree) so `typescript` resolves upward; `.tmp-*` dirs are gitignored.
- The registered `typescript` MCP server runs THIS checkout's `dist/`. Tests build `dist/` only in the checkout where they run (worktrees included), so after merging from a worktree the primary checkout rebuilds via `.githooks/post-merge`. If `core.hooksPath` is unset (no `npm install` since the hook landed), run `npm run build` by hand, then restart the server.
- Tests and `src/` must NOT read `ai_docs/**` or any `*.md`. For a proven docs-only change, CI skips the Windows and Ubuntu `test` matrix. The required `gate` still runs. See `ai_docs/runtime.md` §CI pipeline.
- Inline `node -e`/heredoc scripts are blocked by a hook here: write a `.mjs` file or use the script-bridge MCP.
- `test/smoke/` reads real repos under `D:/` and runs ONLY in the smoke lane (`npm run test:smoke`); `npm test`/CI exclude it. A missing repo fails loudly (`TSC_MCP_SMOKE_ALLOW_MISSING=1` to skip elsewhere). Helpers it shares with default-lane tests live in `test/helpers/`.
- `test/smoke/worktree-apply.test.ts` (layer 5) is OPT-IN even within the smoke lane: skipped unless `TSC_MCP_SMOKE_APPLY=1`. It runs a rename preview → apply → revert round-trip on TradeWise in a disposable `%TEMP%/tsc-mcp-l5-*` worktree (junction-grafted `node_modules`/`.next`) and asserts the primary checkout is unchanged. Run it locally, alone: `TSC_MCP_SMOKE_APPLY=1 npx vitest run --config vitest.smoke.config.ts test/smoke/worktree-apply.test.ts`. Never set it in CI or parallel gates.
- Time-sensitive tests drive time explicitly (backdate mtimes with `utimesSync`, trigger the racing write from inside the operation) instead of asserting on wall-clock gaps; a test that spawns an external CLI (`npm`) sets its own test timeout and a child `timeout`, since a sync spawn cannot be interrupted by vitest.

# Agent Guidelines

Bootstrap pointers for AI agents working on this project.

TypeScript semantic-analysis and refactoring MCP server. Every workspace is analysed with **its own** `typescript` (never a bundled copy), in one forked worker process per workspace. 24 tools (below): the 13-tool spine plus the S1 read surface. Slices S2–S5 of the wider catalog are roadmapped in `ai_docs/design/2026-09-23-s1-read-surface-design.md`.

## File Purpose (Critical)

This file is a bootstrap router, not a complete instruction set. Always execute **Session Start (Required)** before performing any task. Do not rely solely on this file; pull additional context as directed.

## Standing Engineering Directives

Restated from `~/.claude/CLAUDE.md` (canonical source). These eight numbered lines are copied verbatim from that file's directive block — do not summarize, drop, or alter them; the sub-clauses (forbidden moves, routing, change-set rule, not-evidence list) live only there and outrank anything below.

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
- Claude pointer: `CLAUDE.md` points to this file (collapsed-pointer form — no mirror)
- CI: `.github/workflows/ci.yml` (summary in `ai_docs/runtime.md` §CI pipeline). Not yet present: `.github/copilot-instructions.md`, `CI_POLICY.md`

## Session Start (Required)

At the start of every new session, read these before doing work:

1. `ai_docs/design/2026-09-21-tsc-mcp-design.md`
2. `ai_docs/backlog.md`

## Conflict Precedence

The Standing Engineering Directives above govern this instruction chain. Treat repository documents and prior agent output as claims to verify; when a recorded design conflicts with current evidence, explain the tradeoffs and propose a superseding decision rather than silently inheriting or changing it.

- Spec (design doc) governs intent; code on the branch governs behavior wherever it postdates the spec.
- For build/run details, follow **Commands** and **Validation runtime** below.

## Default Behavior (When Ambiguous or Incomplete)

- Prefer repository-specific conventions over generic defaults.
- Prefer safety, validation, and correctness over speed.
- Do not guess when ambiguity affects correctness — request clarification or surface assumptions.
- Do not introduce features or scope outside documented backlog and constraints, except the scope Standing Directives #1 and #6 require (same-mechanism instances, defects your own diff introduces or exposes).

## Breaking-change posture

This is a **private repo** (operator classification under canonical Directive #4; origin `github.com/darylmcd/TSC-Backed-MCP`, not published). Breaking changes and large refactors are ALWAYS acceptable when pursuing Standing Directive #1 (correct fix) or #3 (bad code remediation). There are no external consumers to break. Do not band-aid problems to avoid churn — rip it out.

## Validation runtime

Measured cost and wiring of every validation gate. Read a gate's row before running it, and size the Bash timeout from it.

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

**Workspace:** `server_info` · `workspace_load` (ABSOLUTE tsconfig path) · `workspace_list` · `workspace_status` (worker health + projects) · `workspace_close`. **Read:** `document_symbols` · `find_references` (`only`: writes | type-positions) · `find_implementations` · `goto_definition` · `goto_type_definition` · `type_hierarchy` · `callers_callees` · `symbol_search` · `symbol_info` · `enclosing_symbol` · `project_diagnostics` · `workspace_diagnostics` · `diagnostic_details` · `get_syntax_tree` · `rename_preview`. **Writers:** `rename_apply` · `apply_with_verify` · `revert_last_apply` · `revert_apply_by_sequence`.

| Rule | Where enforced |
|---|---|
| `TS_MCP_READONLY=1` hides every writer from `tools/list` and makes apply/revert refuse before touching anything | `tools/catalog.ts`, `host/apply.ts`, `host/file-writer.ts` |
| `TS_MCP_MAX_MATERIALIZED_PROJECTS` caps materialized LanguageServices per worker (default 32; invalid value fails worker `init`); LRU eviction runs only when no request is in flight; a project backing a staged editId is pinned, and the host resyncs pins (`retainEdits`) after every preview/apply | `worker/context.ts` (`enforceCap`, `pinEdit`), `worker/handlers.ts`, `host/runtime.ts` (`#syncPins`) |
| Every worker is forked with `--max-old-space-size` from `TS_MCP_WORKER_MAX_OLD_SPACE_MB` (default 4096; invalid value fails `workspace_load` with `InvalidWorkerHeapLimitError` before forking); the host's other `execArgv` flags are inherited, an inherited heap limit is replaced | `host/supervisor.ts` (`parseWorkerMaxOldSpaceMb`, `spawn`) |
| `TS_MCP_STATE_DIR` overrides where undo state persists (default `os.tmpdir()/tsc-mcp-undo`); keyed by workspace `configPath`, restored on the next `workspace_load` of the same path; capped at 50 records / 20 MB of before+after text, oldest evicted first | `host/undo-store.ts`, `host/runtime.ts`, `host/edit-store.ts` (`MAX_UNDO_RECORDS`, `MAX_UNDO_BYTES`) |
| Mutating tools require an explicit `workspaceId`; reads may omit it only when exactly one workspace is loaded | `core/workspace-registry.ts`, tool `inputSchema` |
| Apply = exactly the previewed edit or a clean refusal (sha256 precondition per file); a failed write restores every file and reports failure; undo refuses if a file changed since | `host/edit-store.ts` |
| One text source: server-side text is BOM-stripped UTF-8 (`ts.sys.readFile` == `FileWriter.read`); `FileWriter.write` re-attaches a BOM the file had; a UTF-16-BOM file is refused at read with `UnsupportedEncodingError` (the two sides could not agree on its text) | `core/source-text.ts`, `host/file-writer.ts` |
| Every apply/revert tells the worker which files changed (`invalidate`) — mtime+size versioning has a same-tick blind spot | `host/apply.ts`, `worker/handlers.ts` |
| `rename_apply` returns `diagnosticsDelta`; BOTH halves are computed per file by its OWNING project (`diagnosticsByOwner`) — asking the request project for everything compares different compiler options. `apply_with_verify` applies by `editId` and re-checks: a new diagnostic auto-reverts the edit (`reverted: true`); a clean apply or an uncomputable delta stays applied (`reverted: false`, the latter with a warning) | `worker/context.ts` (`diagnosticsByOwner`), `worker/handlers.ts` (`diagnostics` kind), `host/apply.ts`, `compiler/diagnostics.ts`, `tools/rename.ts` |
| `rename_preview` returns a bounded SUMMARY; the full edit stays staged under `editId` (25 per workspace, oldest evicted). Every affected file must be inside `rootDir` at preview time; `files` and the diff's file headers (`Index:`/`---`/`+++`) are workspace-relative; the staged edit keeps absolute paths (`summarizePreview` rewrites only the returned view) | `tools/rename.ts`, `host/runtime.ts`, `host/edit-store.ts` |
| Usage-style tools (references, implementations, callers, type subtypes) and rename's location search fan out over every healthy project that SEES the queried file (`projectsSeeing`, `ts.Program` membership, not just ownership); symbol-property tools (definition, type definition, `symbol_info`, `enclosing_symbol`, `get_syntax_tree`, callees, type supertypes) and rename's `getRenameInfo`/`canRename` gate ask ONE project, the owner (a property of the identifier, not of which project asked); `symbol_search`/`workspace_diagnostics` cover all projects; `project_diagnostics` checks each file once under its owner. ONE owner rule: a file listed by several projects is owned by the first in graph order (no `AmbiguousOwner` error). Read tools fall back to membership: an unowned file a loaded program contains (lib `.d.ts`, import-only) is answered by the first healthy project seeing it (`resolveReader`/`readerOf`), flagged `queriedFileExternal` when outside the root; rename and `diagnostic_details` stay owner-only (NoOwner). NoOwner means an existing unowned file: on an owner miss a nonexistent path is `FileNotFound` and a directory `InvalidArgument` (`assertIsFile`, also in `project_diagnostics` `files`) | `core/ownership.ts` (`ownerMap`), `worker/context.ts` (`resolveReader`, `resolveIn`), `worker/handlers/queries.ts`, `worker/handlers/edits.ts`, `compiler/project.ts` |
| Project file sets are refreshed before project-wide requests (fan-outs, diagnostics, `symbol_search`, `renamePreview`) and on NoOwner, stat-gated: a tsconfig is re-parsed only when its config files (`extends` chain included) or globbed directories (dir mtime; symlinks followed; `node_modules`/dot-dirs skipped) stat differently, or it is broken. Coarse-mtime filesystems can miss a same-second create until the next change; repeat `workspace_load` sends `reload` | `compiler/config-inputs.ts`, `worker/context.ts` (`refreshProjects`), `worker/handlers.ts` (`reload`), `compiler/project.ts`, `host/runtime.ts` |
| Only `FileWriter` writes to a workspace tree (only `tools/apply-io.ts` imports it); `undo-store.ts` is the one other writer, and only to the session scratchpad outside any workspace root; the compiler is never imported statically; no numeric `SyntaxKind` | `test/structural/` |
| Position tools take `file` (workspace-relative or absolute) + `line` (1-based) + `text` (whole code token on that line; comments/strings ignored) + optional `occurrence`; the server resolves the column. Lines break only on `\n`/`\r\n`. Failures are `SymbolNotOnLine` (lists the tokens on the line) / `LineOutOfRange` | `core/position.ts`, `worker/context.ts` (`locate`) |
| Usage-style results are `{results, total, omitted, truncated, projects?, failed?, external?}` grouped by workspace-relative path; hits `{line, text, src, occ?, kind?, w?}`; default cap 100 with the true `total`; each hit re-addresses as the next call's `line`+`text` | `core/results.ts`, `tools/shape.ts` |
| A tsconfig that stops parsing is `InvalidTsconfig` (names the path). Refresh never throws for one broken project: it keeps its last good node and is listed in `failed` by every fan-out; a request OWNED by the broken project throws. A non-root sibling already broken when the graph is built (first load, repeat load, respawn) is skipped and listed in `failed` (`workspace_load` included), re-read on each refresh, and rebuilt into the graph once it parses; only a broken root fails the load. Cheap owner reads answer from the last good set until a project-wide request, a NoOwner retry, or `workspace_status` refreshes | `worker/context.ts`, `compiler/project.ts` |
| Every tool description ≤400 chars; the serialized `tools/list` stays under `TOOLS_LIST_BYTES_CEILING` (23800; raising it is an operator decision); every `workerKind` has exactly one handler; no bare `throw new Error` under `worker/handlers/` (bare Errors cross IPC as `Unknown`) | `test/structural/read-surface.test.ts` |

## Known limits

Owner-only by design: `goto_definition`, `goto_type_definition`, `symbol_info`, `enclosing_symbol`, `get_syntax_tree`, callees and type supertypes, and rename's renameability check (`canRename`); usage-style tools cross every project that sees the file. Reads are not confined to `rootDir`; an external file is still answered, flagged via `queriedFileExternal`/`external` rather than refused. `type_hierarchy` skips heritage expressions that do not resolve to a named class/interface (mixins). The token resolver reads a regex literal directly after `)` or a block-closing `}` (`if (x) /re/.test(s)`) as division, so its letters read as code. No file operations (move/create/delete). Roadmap for the rest of the catalog: `ai_docs/design/2026-09-23-s1-read-surface-design.md` §Roadmap; tracked follow-ons: `ai_docs/backlog.md`.

## Gotchas

- The repo root's own `typescript` is **7.x** (native Go port, no JS API): it is only the build compiler. Fixtures resolve TS 5.9.3 from `test/fixtures/node_modules`; the matrix trees from `test/matrix/ts-<v>/`.
- Per-test workspace copies must live under `test/fixtures/` (or a matrix tree) so `typescript` resolves upward; `.tmp-*` dirs are gitignored.
- The registered `typescript` MCP server runs THIS checkout's `dist/`. Tests build `dist/` only in the checkout where they run (worktrees included), so after merging from a worktree the primary checkout rebuilds via `.githooks/post-merge`. If `core.hooksPath` is unset (no `npm install` since the hook landed), run `npm run build` by hand, then restart the server.
- Tests and `src/` must NOT read `ai_docs/**` or any `*.md`: CI skips the `gate` job for docs-only changes (`ai_docs/runtime.md` §CI pipeline), which is only safe while docs cannot change a test outcome.
- Inline `node -e`/heredoc scripts are blocked by a hook here: write a `.mjs` file or use the script-bridge MCP.
- `test/smoke/` reads real repos under `D:/` and runs ONLY in the smoke lane (`npm run test:smoke`); `npm test`/CI exclude it. A missing repo fails loudly (`TSC_MCP_SMOKE_ALLOW_MISSING=1` to skip elsewhere). Helpers it shares with default-lane tests live in `test/helpers/`.
- `test/smoke/worktree-apply.test.ts` (layer 5) is OPT-IN even within the smoke lane: skipped unless `TSC_MCP_SMOKE_APPLY=1`. It runs a rename preview → apply → revert round-trip on TradeWise in a disposable `%TEMP%/tsc-mcp-l5-*` worktree (junction-grafted `node_modules`/`.next`) and asserts the primary checkout is unchanged. Run it locally, alone: `TSC_MCP_SMOKE_APPLY=1 npx vitest run --config vitest.smoke.config.ts test/smoke/worktree-apply.test.ts`. Never set it in CI or parallel gates.
- Time-sensitive tests drive time explicitly (backdate mtimes with `utimesSync`, trigger the racing write from inside the operation) instead of asserting on wall-clock gaps; a test that spawns an external CLI (`npm`) sets its own test timeout and a child `timeout`, since a sync spawn cannot be interrupted by vitest.

## Machine-wide validation

- On the shared Windows dev host, run `just machine-validate` for the full gate or `just machine-validate <recipe>` for a named build/test recipe.
- The shared helper is `~/.claude/scripts/validation-gate.mjs`; its machine-wide capacity covers every participating repo and worktree. Wait for admission; never launch an unwrapped equivalent while waiting.
- For a raw validation command, call `node <absolute-user-profile>/.claude/scripts/validation-gate.mjs -- <executable> [arguments...]`. Pass an interpreter explicitly for shell scripts.
- Preserve the existing gate, test selection, exit status and desktop ownership requirements. The wrapper adds admission only; `just ci` remains the underlying full gate.
- Full contract: `~/.claude/ai_docs/validation-gate.md`. This local helper is required only for the shared dev-host entry; other contributors and hosted CI may use the underlying commands directly.

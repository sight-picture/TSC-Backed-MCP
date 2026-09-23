# Agent Guidelines

Bootstrap pointers for AI agents working on this project.

TypeScript semantic-analysis and refactoring MCP server. Every workspace is analysed with **its own** `typescript` (never a bundled copy), in one forked worker process per workspace. Spine only: 13 tools (below); the wider catalog is a later plan.

## File Purpose (Critical)

This file is a bootstrap router, not a complete instruction set. Always execute **Session Start (Required)** before performing any task. Do not rely solely on this file; pull additional context as directed.

## Standing Engineering Directives

Restated from `~/.claude/CLAUDE.md` (canonical source). These eight directive **cores** (the bold titles) override expedience and are verbatim — do not summarize, drop, or alter them. The one-line gloss after each is a condensed summary for quick reference; the authoritative `Fires`/`Prevents`/`Edge` detail lives in `~/.claude/CLAUDE.md`.

1. **Correct fix > quick fix.** Choose the root-cause fix over the symptom patch. A quick fix is acceptable only when the correct fix is genuinely out of scope — then say why and file a backlog row (per #3) before shipping it.
2. **Optimize for AI consumption by default.** Write AI-facing files (`AGENTS.md`, `ai_docs/**`, prompts, planning/runtime/audit docs) as machine input: tables over prose, structured data over paragraphs, pointers over duplication. Human-facing files (`README.md` landing pages, `docs/**`) get prose.
3. **Bad code is never silent.** When you observe bad code in ANY file you touch (the edit target, an adjacent file, an import, a test), (a) call it out and (b) recommend an appropriately-sized backlog row (one regression shape; ~4 prod / ~3 test files is the advisory target, never a gate on filing the row). Editing a bad section does not absolve the obligation to flag it.
4. **Private repos accept breaking changes.** For private repos (everything under `C:/Code-Repo/` EXCEPT `Roslyn-Backed-MCP`), breaking changes are the standing default when pursuing #1 or #3 — rip it out. "External consumer" = outside your ownership (a published artifact or third party); another local repo, an owned DB, or internal cross-repo coupling do NOT count. Only publication flips a repo into ADR + migration mode.
5. **Never assume prior agent work is correct — re-derive, don't inherit.** Work labeled done/verified/shipped carries no presumption of correctness; check it against current ground truth (read the code, re-run the reasoning, confirm cited paths still resolve). Fires with special force on model-handoff reviews.
6. **Match change size to task value.** Correct ≠ maximal. #1 and #4 license root-cause fixes and breaking changes but do not mandate gold-plating — the smallest change that fully fixes the root cause wins. Flag adjacent bad code per #3 rather than fixing it inline.
7. **Verify your own work before declaring done.** Don't claim done/fixed/passing without evidence you generated this session (ran the test, read the output, exercised the path). Can't verify? Say so — don't imply success you didn't observe.
8. **No secrets in code.** Never introduce, hardcode, echo, log, or commit a credential, key, token, or secret — they live in env vars / user-secrets / a vault. Finding an existing one = flag per #3.

## Canonical Rule Sources

- Design (binding authority): `ai_docs/design/2026-09-21-tsc-mcp-design.md`
- Plan + binding amendments A1–A9: `ai_docs/plans/2026-09-21-tsc-mcp-spine.md` (amendments override its snippets)
- Workflow and collaboration: `ai_docs/workflow.md`
- Build/run/test commands: `ai_docs/runtime.md`
- Open work / backlog rules: `ai_docs/backlog.md` (see **Agent contract** in that file)
- Doc index: `ai_docs/README.md` routes to every other agent doc by task
- Claude pointer: `CLAUDE.md` points to this file (collapsed-pointer form — no mirror)
- Not yet present (no CI or Copilot usage exists in this repo): `.github/copilot-instructions.md`, `CI_POLICY.md`

## Session Start (Required)

At the start of every new session, read these before doing work:

1. `ai_docs/design/2026-09-21-tsc-mcp-design.md`
2. The **Amendments** table at the top of `ai_docs/plans/2026-09-21-tsc-mcp-spine.md`
3. `ai_docs/backlog.md`

## Conflict Precedence

- Spec (design doc) over plan; plan Amendments over the plan's original snippets; code on the branch over both when it postdates them.
- For build/run details, follow **Commands** and **Validation runtime** below.

## Default Behavior (When Ambiguous or Incomplete)

- Prefer repository-specific conventions over generic defaults.
- Prefer safety, validation, and correctness over speed.
- Do not guess when ambiguity affects correctness — request clarification or surface assumptions.
- Do not introduce features or scope outside documented backlog and constraints.

## Breaking-change posture

This is a **private repo** (no remote, not published). Breaking changes and large refactors are ALWAYS acceptable when pursuing Standing Directive #1 (correct fix) or #3 (bad code remediation). There are no external consumers to break. Do not band-aid problems to avoid churn — rip it out.

## Validation runtime

Measured cost and wiring of every validation gate. Read a gate's row before running it, and size the Bash timeout from it.

| gate | command | typical duration (measured 2026-09-21) | Bash timeout / background | hooks | CI-equivalent filter | regen companions | flake registry | parallelSafe |
|---|---|---|---|---|---|---|---|---|
| typecheck (src + test) | `npm run typecheck` | 4 s | default | — | — | — | — | true |
| full suite | `npx vitest run` | 20 s (builds `dist/`, installs the TS matrix trees on first run — needs network once — forks real workers, reads the 4 real target repos) | default; first run after a clean clone ~1 min | — | — | `test/matrix/ts-*/` and `test/fixtures/node_modules/` are gitignored installs | — | false (shares `dist/` and the matrix trees) |
| structural guards only | `npx vitest run test/structural test/registration.test.ts` | 3 s | default | — | — | — | — | true |

## Commands

| Task | Command |
|---|---|
| Build | `npm run build` (TS 7 native `tsc`; emits `dist/`) |
| Typecheck incl. tests | `npm run typecheck` |
| Test | `npx vitest run` |
| Install matrix compilers | `npm run matrix:install` (idempotent; also run by the vitest global setup) |
| Run the server | `node dist/host/cli.js` (stdio MCP) |

## Architecture (one-screen map)

| Layer | Path | Rule |
|---|---|---|
| Host process | `src/host/` | MCP server, `Runtime` (workspace table + one `EditStore`/write-io per workspace), `Supervisor` (forks workers), `apply.ts` (commit/revert lifecycle + worker invalidation), `file-writer.ts` |
| Worker process | `src/worker/` | One per workspace, `child_process.fork` (NOT `worker_threads`: a shared heap would let one OOM kill the host). Loads the workspace's own `typescript` |
| Compiler adapter | `src/compiler/` | `resolve-typescript.ts` (range `>=5.6.0 <7.0.0`, probes a constructed LanguageService), `project.ts` (lazy LanguageService per project), `edits.ts` (rename → `EditPreview`) |
| Pure core | `src/core/` | No compiler import: paths/containment, splice, hashing, caps, diagnostics delta, tsconfig graph, ownership, registry, types |
| Tools | `src/tools/` | One descriptor per tool (`name` + `readOnly` adjacent and literal — the structural guard scans for them); `catalog.ts` lists them; `apply-io.ts` is the only importer of `FileWriter` outside `file-writer.ts` itself |

## Tool surface

`server_info` · `workspace_load` (ABSOLUTE tsconfig path) · `workspace_list` · `workspace_status` · `workspace_close` · `document_symbols` · `find_references` · `goto_definition` · `rename_preview` · **writers:** `rename_apply` · `apply_with_verify` · `revert_last_apply` · `revert_apply_by_sequence`.

| Rule | Where enforced |
|---|---|
| `TS_MCP_READONLY=1` hides every writer from `tools/list` and makes apply/revert refuse before touching anything | `tools/catalog.ts`, `host/apply.ts`, `host/file-writer.ts` |
| `TS_MCP_STATE_DIR` overrides where undo state persists (default `os.tmpdir()/tsc-mcp-undo`); keyed by workspace `configPath`, restored on the next `workspace_load` of the same path; capped at 50 records / 20 MB of before+after text, oldest evicted first | `host/undo-store.ts`, `host/runtime.ts`, `host/edit-store.ts` (`MAX_UNDO_RECORDS`, `MAX_UNDO_BYTES`) |
| Mutating tools require an explicit `workspaceId`; reads may omit it only when exactly one workspace is loaded | `core/workspace-registry.ts`, tool `inputSchema` |
| Apply = exactly the previewed edit or a clean refusal (sha256 precondition per file); a failed write restores every file and reports failure; undo refuses if a file changed since | `host/edit-store.ts` |
| One text source: server-side text is BOM-stripped UTF-8 (`ts.sys.readFile` == `FileWriter.read`); `FileWriter.write` re-attaches a BOM the file had; a UTF-16-BOM file is refused at read with `UnsupportedEncodingError` (the two sides could not agree on its text) | `core/source-text.ts`, `host/file-writer.ts` |
| Every apply/revert tells the worker which files changed (`invalidate`) — mtime+size versioning has a same-tick blind spot | `host/apply.ts`, `worker/handlers.ts` |
| `rename_apply` returns `diagnosticsDelta`; BOTH halves are computed per file by its OWNING project (`diagnosticsByOwner`) — asking the request project for everything compares different compiler options. `apply_with_verify` applies by `editId` and re-checks: a new diagnostic auto-reverts the edit (`reverted: true`); a clean apply or an uncomputable delta stays applied (`reverted: false`, the latter with a warning) | `worker/handlers.ts`, `host/apply.ts`, `compiler/diagnostics.ts`, `tools/rename.ts` |
| `rename_preview` returns a bounded SUMMARY; the full edit stays staged under `editId` (25 per workspace, oldest evicted). Every affected file must be inside `rootDir` at preview time | `tools/rename.ts`, `host/runtime.ts`, `host/edit-store.ts` |
| `find_references` and rename's location search now cross every project that SEES the queried file (`projectsSeeing`, `ts.Program` membership, not just ownership); `goto_definition` and rename's `getRenameInfo`/`canRename` gate remain owner-only (renameability is a property of the identifier, not of which project asked) | `compiler/project.ts`, `worker/handlers.ts` |
| Project file sets are re-read from the tsconfig before project-wide requests (`findReferences`, `renamePreview`) and on NoOwner; repeat `workspace_load` sends `reload` | `worker/handlers.ts`, `compiler/project.ts`, `host/runtime.ts` |
| Only `FileWriter` writes to a workspace tree (only `tools/apply-io.ts` imports it); `undo-store.ts` is the one other writer, and only to the session scratchpad outside any workspace root; the compiler is never imported statically; no numeric `SyntaxKind` | `test/structural/` |

## Known limits

`goto_definition` and rename's renameability check (`canRename`) are answered by the ONE project that owns the file (the result names it) — `find_references` and rename's location search cross every project that sees the file instead. Reads are not confined to `rootDir`; an external file is still answered, flagged via `queriedFileExternal`/`external` rather than refused. No file operations (move/create/delete). See `ai_docs/backlog.md` for tracked follow-ons.

## Gotchas

- The repo root's own `typescript` is **7.x** (native Go port, no JS API): it is only the build compiler. Fixtures resolve TS 5.9.3 from `test/fixtures/node_modules`; the matrix trees from `test/matrix/ts-<v>/`.
- Per-test workspace copies must live under `test/fixtures/` (or a matrix tree) so `typescript` resolves upward; `.tmp-*` dirs are gitignored.
- Inline `node -e`/heredoc scripts are blocked by a hook here: write a `.mjs` file or use the script-bridge MCP.
- `test/smoke/` reads real repos under `C:/Code-Repo/`; a missing repo fails loudly (`TSC_MCP_SMOKE_ALLOW_MISSING=1` to skip elsewhere).

# workspace-load-path-validation — Refuse non-tsconfig files in workspace_load

**row:** `workspace-load-path-validation` · **pri:** `Medium` · **size:** `S`

## Anchors

- `src/host/runtime.ts`

## Acceptance

- [ ] `workspace_load` refuses a file that is not a TypeScript/JavaScript project config (decide the rule: a tsconfig- or jsconfig-named JSON, or JSON carrying at least one of `compilerOptions`/`files`/`include`/`references`/`extends`) with a `WorkspaceLoadError` naming the path and what was expected.
- [ ] A directory path either resolves to the directory's own tsconfig when present or fails with a message that names that candidate path (not the bare "No tsconfig file at" + directory).
- [ ] Tests for both cases.

## Evidence

- `workspace_load {path: "C:/Code-Repo/TradeWise/frontend/package.json"}` SUCCEEDS: `{"workspaceId":"ws_5","configPath":".../package.json","projects":[{"path":".../package.json","fileCount":554}]}` — the default include (`**/*`) pulls in 554 files with default compiler options (no `paths`, no `jsx`), so every later answer is silently wrong for the repo.
- `workspace_load {path: "C:/Code-Repo/TradeWise/frontend"}` (directory containing tsconfig.json) → `WorkspaceLoadError: No tsconfig file at C:/Code-Repo/TradeWise/frontend` — true but not actionable.
- `src/host/runtime.ts:61` only checks `existsSync && isFile()`.
- Source: field test 2026-09-24 (p1-lifecycle.mjs).

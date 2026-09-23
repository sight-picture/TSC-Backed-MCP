# Architecture
<!-- purpose: Current system architecture — Code Map (where code lives), entry points, data flow, key abstractions. -->

## Overview

- **Runtime:** Node.js (TypeScript 7 native `tsc` build), MCP stdio server (`@modelcontextprotocol/sdk`)
- **Shape:** host process + one forked worker process per loaded workspace, each worker running the workspace's own `typescript` compiler

## Entry points

| Process / host | Entry-point file | Starts |
|----------------|------------------|--------|
| MCP server (host) | `src/host/cli.ts` | Calls `main()` in `src/host/server.ts`; writes startup failures to stderr (stdout is the MCP protocol channel) |
| MCP server (composition) | `src/host/server.ts` | `createServer()` wires `Runtime`, registers every tool from `tools/catalog.ts` over the stdio transport |
| Worker process | `src/worker/entry.ts` | Forked per workspace by `Supervisor` (`src/host/supervisor.ts`); loads that workspace's own `typescript` |

## Code Map

| Domain / Feature | Source path(s) | Key types | Tests |
|------------------|----------------|-----------|-------|
| Host process | `src/host/` | `Runtime`, `Supervisor`, `EditStore`, `FileWriter` | `test/edit-store.test.ts`, `test/apply-failure.test.ts`, `test/file-writer.test.ts` |
| Worker process | `src/worker/` | `entry.ts`, `handlers.ts` | `test/matrix/`, `test/smoke/` |
| Compiler adapter | `src/compiler/` | `resolve-typescript.ts`, `project.ts`, `edits.ts`, `diagnostics.ts` | `test/resolve-typescript.test.ts` |
| Pure core | `src/core/` | `paths.ts`, `splice.ts`, `hash.ts`, `workspace-registry.ts`, `types.ts` | `test/splice.test.ts`, `test/workspace-registry.test.ts` |
| Tools | `src/tools/` | `catalog.ts`, `apply-io.ts`, one descriptor module per tool | `test/registration.test.ts`, `test/structural/` |

## Data flow

```
MCP client → src/host/server.ts (McpServer) → src/tools/<tool>.ts → src/host/runtime.ts (Runtime)
  → src/host/supervisor.ts (per-workspace worker, child_process.fork) → src/worker/handlers.ts
  → src/compiler/project.ts (workspace's own typescript LanguageService)

Mutating tool (rename_apply, revert_*) additionally routes through:
  src/host/edit-store.ts (EditStore, precondition check) → src/host/file-writer.ts (FileWriter, sole disk writer)
  → src/host/apply.ts (invalidate → worker re-reads changed files)
```

## Key abstractions

| Abstraction | Source path | Role |
|-------------|-------------|------|
| `Runtime` | `src/host/runtime.ts` | Workspace table; owns one `EditStore` + write-io per workspace |
| `Supervisor` | `src/host/supervisor.ts` | Forks and supervises one worker process per workspace (`child_process.fork`, not `worker_threads` — isolates OOM) |
| `WorkspaceRegistry` | `src/core/workspace-registry.ts` | `WorkspaceEntry = { id, configPath, rootDir }`; `resolve()` enforces mutating-tools-require-`workspaceId` |
| `EditStore` | `src/host/edit-store.ts` | Per-workspace (`new EditStore(workspaceId)`); stages a preview, commits with sha256 precondition check, undo/revert |
| `FileWriter` | `src/host/file-writer.ts` | The only module permitted to write to disk (enforced by `test/structural/`); one BOM-stripped UTF-8 text source shared with the compiler adapter; refuses UTF-16-BOM files with `UnsupportedEncodingError` |
| `applyChanges` | `src/core/splice.ts` | Ascending-sort + running-max-end overlap sweep; throws `OverlappingChangeError` rather than corrupting text |

## Known Gaps

`goto_definition` and rename's renameability check (`canRename`) are answered by the ONE project that owns the file — `find_references` and rename's location search now cross every project that sees the file (`projectsSeeing`, Program membership). Reads are not confined to `rootDir`; an external file is still answered, flagged via `queriedFileExternal`/`external` rather than refused. No file operations (move/create/delete). See `ai_docs/backlog.md` for tracked follow-ons.

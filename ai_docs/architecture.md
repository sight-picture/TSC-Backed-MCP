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
| Worker process | `src/worker/` | `entry.ts`, `handlers.ts`, `context.ts`, `handlers/*.ts` | `test/handler-registry.test.ts`, `test/matrix/`, `test/smoke/` |
| Compiler adapter | `src/compiler/` | `resolve-typescript.ts`, `project.ts`, `edits.ts`, `diagnostics.ts`, `diagnostic-report.ts`, `reference-roles.ts` | `test/resolve-typescript.test.ts`, `test/reference-roles.test.ts`, `test/diagnostic-report.test.ts` |
| Project and module graphs | `compiler/project.ts` (buildProjectTable, ProjectHost.moduleGraph), `worker/context.ts` (installed topology), `worker/handlers/structure.ts` (selection, coverage, caps), `tools/project-graph.ts`, `tools/module-dependencies.ts`, `tools/find-circular-imports.ts`, `tools/shape.ts` | ConfigTopology, ModuleGraph, ModuleFact, RawCircularImports | `test/matrix/versions.test.ts`, `test/tool-contracts.ts`, `test/types/ts-types.assert.ts` |
| Test references | `src/compiler/project.ts` (attached roots, direct module sites, canonical symbols and member access), `src/worker/handlers/structure.ts` (per-project pairs, selection and failure isolation), `src/tools/test-reference-map.ts`, `src/tools/test-related-files.ts`, `src/tools/schema.ts`, `src/tools/shape.ts` | TestReference, RawTestReferences | `test/matrix/versions.test.ts`, `test/tool-contracts.ts`, `test/tool-shape.test.ts` |
| Class cohesion | `src/compiler/project.ts` (field symbols and class-local IDs), `src/analysis/cohesion.ts` (unordered pairs), `src/worker/handlers/structure.ts` (shared property metric selection), `src/tools/get-cohesion-metrics.ts`, `src/tools/shape.ts` | RawCohesionMetrics | `test/matrix/versions.test.ts`, `test/tool-contracts.ts`, `test/tool-shape.test.ts` |
| Callable complexity | `src/compiler/project.ts` (shared Program members, iterative callable walk), `src/analysis/complexity.ts` (branch counters and score), `src/worker/handlers/structure.ts` (first owners and global exact file selection), `src/tools/get-complexity-metrics.ts`, `src/tools/shape.ts` | BranchCounts, RawComplexityMetrics | `test/matrix/versions.test.ts`, `test/tool-contracts.ts`, `test/tool-shape.test.ts` |
| Module coupling | `src/worker/handlers/structure.ts` (shared adjacency and library targets), `src/analysis/coupling.ts` (distinct degrees and instability), `src/tools/get-coupling-metrics.ts`, `src/tools/shape.ts` | RawCouplingMetrics | `test/matrix/versions.test.ts`, `test/tool-contracts.ts`, `test/tool-shape.test.ts` |
| Type coverage | `src/compiler/project.ts` (declaration and signature types, assignment targets), `src/analysis/type-coverage.ts` (counts and fraction), `src/worker/handlers/structure.ts` (shared physical source selection, ordering and cap), `src/tools/type-coverage.ts`, `src/tools/shape.ts` | TypeSite, RawTypeCoverage | `test/matrix/versions.test.ts`, `test/tool-contracts.ts`, `test/tool-shape.test.ts`, `test/types/ts-types.assert.ts` |
| Duplicate code | `src/compiler/project.ts` (ordered token IDs and original spans), `src/analysis/duplicate-code.ts` (suffix ranks, shared prefixes, maximal intervals and bounded sampling), `src/worker/handlers/structure.ts` (first owners, alias selection and range projection), `src/tools/find-duplicated-code.ts`, `src/tools/shape.ts` | TokenStream, RawDuplicatedCode | `test/matrix/versions.test.ts`, `test/tool-contracts.ts`, `test/tool-shape.test.ts` |
| Unused imports | `src/compiler/project.ts` (local alias identity, JSX factories and JS JSDoc), `src/worker/handlers/structure.ts` (first owners, global exact selection and cap), `src/tools/find-unused-imports.ts`, `src/tools/shape.ts` | ImportFact, RawUnusedImports | `test/matrix/versions.test.ts`, `test/tool-contracts.ts`, `test/tool-shape.test.ts` |
| Unused symbols | `src/compiler/project.ts` (diagnostics, declaration identities, module slots and emit paths), `src/analysis/unused-symbols.ts` (finite package matching and iterative reachability), `src/worker/handlers/structure.ts` (manifest reads, root pairing, ownership and coverage), `src/tools/find-unused-symbols.ts`, `src/tools/shape.ts` | Binding, Entry, Root, CoverageGap, RawUnusedSymbols | `test/matrix/versions.test.ts`, `test/tool-contracts.ts`, `test/tool-shape.test.ts` |
| Import cycles | `src/analysis/import-cycles.ts` (iterative Kosaraju over per-project adjacency) | Cyclic strongly connected components | `test/matrix/versions.test.ts` |
| Layer rules | `src/analysis/layer-rules.ts` (per-call pattern assignment), `src/worker/handlers/structure.ts` (site projection), `src/tools/check-layer-violations.ts`, `src/tools/shape.ts` | RawLayerViolations | `test/matrix/versions.test.ts`, `test/tool-contracts.ts`, `test/tool-shape.test.ts` |
| Compiler types | `src/compiler/ts-types.ts` (type-only: every compiler member `src` reads; cast to `TsModule` at both returns of `resolve-typescript.ts`) | `TsModule`, `TsLanguageService`, `TsProgram`, `TsChecker`, `TsNode`; `TsCheckerInternal` (unchecked internal API) | `test/ts-types.test.ts` + `test/types/` (against each supported TypeScript; new shape => add it to `ts-types.assert.ts`) |
| Pure core | `src/core/` | `paths.ts`, `splice.ts`, `hash.ts`, `workspace-registry.ts`, `types.ts`, `position.ts`, `results.ts`, `enclosing.ts`, `diagnostics-summary.ts`, `syntax-kind-names.ts`, `request-errors.ts` | `test/splice.test.ts`, `test/position.test.ts`, `test/results.test.ts`, `test/workspace-registry.test.ts` |
| Tools | `src/tools/` | `catalog.ts`, `apply-io.ts`, `refactor.ts` (generic and named extraction pairs), `format.ts` (document and range pairs), one descriptor per tool | `test/registration.test.ts`, `test/structural/` |

## Layer rules

Moved verbatim from `AGENTS.md` § Architecture (2026-12-14). A new or moved module updates its row.

| Layer | Path | Rule |
|---|---|---|
| Host process | `src/host/` | MCP server, `Runtime` (workspace table + one `EditStore`/write-io per workspace), `Supervisor` (forks workers), `apply.ts` (commit/revert lifecycle + worker invalidation), `file-writer.ts` |
| Worker process | `src/worker/` | One per workspace, `child_process.fork` (NOT `worker_threads`: a shared heap would let one OOM kill the host). Loads the workspace's own `typescript`. `context.ts` = shared plumbing; `handlers/{navigation,symbols,hierarchy,diagnostics,structure,edits}.ts` = one registry group per concern (`handlers/queries.ts` = the fan-out/owner query bodies); `handlers.ts` = lifecycle kinds + dispatch |
| Compiler adapter | `src/compiler/` | `resolve-typescript.ts` (range `>=5.6.0 <7.0.0`, probes a constructed LanguageService), `project.ts` (lazy LanguageService per project), `edits.ts` (rename locations, code fixes, refactors, formatting and import cleanup → `FileTextChanges` → `EditPreview` via `buildFileTextPreview`), `diagnostic-report.ts`, `reference-roles.ts` (full list: `ai_docs/architecture.md` §Code Map) |
| Analysis | `src/analysis/` | Pure algorithms over compiler-neutral data. No compiler import. |
| Pure core | `src/core/` | No compiler import: paths/containment, splice, hashing, caps, diagnostics delta, tsconfig graph, ownership, registry, types, positions (`position.ts`), result envelopes (`results.ts`), `enclosing.ts`, `diagnostics-summary.ts`, `syntax-kind-names.ts`, `request-errors.ts`, `error-codes.ts` |
| Tools | `src/tools/` | `format.ts` shares document and range formatting. `refactor.ts` shares preview and apply across three operations. One descriptor per tool (`name` + `readOnly` adjacent and literal — the structural guard scans for them); `catalog.ts` lists them; `apply-io.ts` is the only importer of `FileWriter` outside `file-writer.ts` itself |

## Data flow

```
MCP client → src/host/server.ts (McpServer) → src/tools/<tool>.ts → src/host/runtime.ts (Runtime)
  → src/host/supervisor.ts (per-workspace worker, child_process.fork) → src/worker/handlers.ts (dispatch) → src/worker/handlers/<group>.ts
  ← src/tools/shape.ts (host-side: relativize, group, cap envelope)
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

## Conventions and policies

| Topic | Rule | Authority |
|-------|------|-----------|
| Agent-facing input/output | `file`+`line`+`text` positions; grouped `{line,text,src}` results; default cap 100 | `ai_docs/design/2026-09-23-s1-read-surface-design.md` |
| Routing | Usage tools fan out over projects that see the file; property tools use the owner | same, D1 |
| Graph lifetime | Install config identities and direct references with the worker project table. Refresh file sets in place. Replace topology on reload or successful repair rebuild. Build uncapped neutral module facts from each healthy Program per request. Project runtime edges to adjacency before selecting and capping whole cyclic groups. Classify all selected Program members before filtering and capping upward sites. Count coupling over all edge kinds per Program before filtering and capping module rows. | `compiler/project.ts`, `worker/context.ts`, `worker/handlers/structure.ts`, `analysis/import-cycles.ts`, `analysis/layer-rules.ts`, `analysis/coupling.ts` |
| Ownership | One rule for every tool: a file listed by several projects is owned by the first in graph order | `core/ownership.ts` (`ownerMap`) |
| Broken tsconfig | `InvalidTsconfig` names the path; fan-outs report `failed` and continue; an owner-broken request throws; a non-root sibling broken at build is skipped, listed in `failed` (also by `workspace_load`) and rebuilt in once it parses | `worker/context.ts`, `compiler/project.ts` |
| Request-path errors | No bare `Error` thrown or rejected under `worker/handlers/` or in the `NAMED_ERROR_MODULES` of `test/structural/scan.ts`; codes by class name in `core/error-codes.ts` | `test/structural/read-surface.test.ts` |

## Known Gaps

Owner-only by design: `goto_definition`, `goto_type_definition`, `symbol_info`, `enclosing_symbol`, `get_syntax_tree`, callees and type supertypes, and rename's renameability check (`canRename`); usage-style tools cross every project that sees the file. Reads are not confined to `rootDir`; an external file is still answered, flagged via `queriedFileExternal`/`external` rather than refused. `type_hierarchy` skips heritage expressions that do not resolve to a named class/interface (mixins). Position resolution uses the workspace compiler snapshot for code slashes or actual JSX; files with neither retain the pure scanner fast path. Comments and leading hashbangs end at ECMAScript line terminators, while agent line numbers remain LF-only. Raw source spellings and reserved-query refusal remain unchanged. No file operations (move/create/delete). Roadmap for the rest of the catalog: `ai_docs/design/2026-09-23-s1-read-surface-design.md` §Roadmap; tracked follow-ons: `ai_docs/backlog.md`.

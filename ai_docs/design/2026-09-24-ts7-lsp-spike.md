# TS 7 backend spike: `tsc --lsp` vs the LanguageService backend

<!-- purpose: Findings of backlog row ts7-lsp-backend-spike: can a TS 7 workspace's own `tsc --lsp --stdio` (typescript-go) back this server's tools? Go/no-go plus a sized plan. -->
<!-- scope: in-repo -->

| Item | Value |
|---|---|
| Status | Spike completed 2026-09-24. Production workspace dispatch still uses the classic backend and refuses TypeScript 7 workspaces. |
| Driver | `scripts/ts7-lsp-spike.mjs` is throwaway. It is not imported by `src/` and is not a `package.json` script. |
| Language server | `typescript-go` 7.0.2 (`typescript@7.0.2`, native `@typescript/typescript-win32-x64/lib/tsc.exe`), Windows 11, Node 24.19.0 |
| Backend compared | This server at base `35be753` (`dist/host/cli.js`) over MCP stdio. TS 6.0.3 was used for the flat tree and TS 5.9.3 for `test/fixtures`. |
| Related | [TypeScript 7 support decision](#typescript-7-support-decision). |

## TypeScript 7 support decision

| Item | Decision |
|---|---|
| Current support | Workspace TypeScript `>=5.6.0 <7.0.0` uses the classic LanguageService. The server refuses TypeScript 7 workspaces because the native compiler lacks that JavaScript API. |
| Operator decision | Add a second backend using the workspace's own `tsc --lsp`. Keep the classic backend for supported TypeScript 5.6–6.x. See the [accepted ADR](../../docs/adr/0001-typescript-7-support.md). |
| Public support trigger | Change the public claim when production dispatch ships, end-to-end evidence covers the advertised TypeScript 7 version range, and release documentation discloses known tool gaps. Loading the repo root is one dispatch proof. Dormant transport and internal 7.1.1-rc results apply only to the tested configurations. |

The recorded 2026-09-24 probe of `typescript@7.0.2` found that the main export exposed version metadata without the classic JavaScript LanguageService. Separate `typescript/unstable/sync`, `typescript/unstable/async` and `typescript/unstable/ast/*` exports exposed checker and AST operations. The LSP handshake declared code-action support. That observation covers capability advertisement only.

## Reproduce

| Step | Command (worktree root) |
|---|---|
| Prereqs | `npm ci && npm run matrix:install && npm run build` |
| Flat, dual-compile (LSP on TS 7, backend on 6.0.3) | `node scripts/ts7-lsp-spike.mjs --workspace <root>/test/matrix/ts-6.0.3` |
| OOP (implementations, call hierarchy) | `node scripts/ts7-lsp-spike.mjs --workspace <root>/test/fixtures/oop` |
| Solution-style + project references | `node scripts/ts7-lsp-spike.mjs --workspace <root>/test/fixtures/solution` |
| Real TS 7 project (backend refuses by design) | `node scripts/ts7-lsp-spike.mjs --workspace <root>` |
| UTF-16 columns | `node scripts/ts7-lsp-spike.mjs --make-utf16-fixture <scratch dir>`, then `--workspace <scratch dir> --no-backend` |
| Options | `--tsc <abs TS 7 bin/tsc>` · `--via-shim` (spawn `node bin/tsc` instead of the exe) · `--trace` · `--json <abs file>` |

Every run finished with exit 0 and reported `leftover pids: []`. No `tsc.exe` was left in `tasklist` afterwards. The leftover check reports `unknown` (and exits 2) when child processes cannot be enumerated; no run hit that.

## Per-tool comparison (same positions, file:line:col)

The driver compares hits as a **multiset** of `file:line:col` keys (1-based UTF-16 col; duplicates are counted, not collapsed). For rename, it compares edit counts per file, not edit positions.

| Side | Column source |
|---|---|
| LSP | `range.start.character + 1`. For call hierarchy, `from.selectionRange`. For `workspace/symbol`, the name token's column on the line: `location.range` starts at `export`. |
| Backend | `character` when the hit has one (diagnostics). `kind: module` callers are col 1, matching the LSP's File-kind `from` at 0:0. Otherwise it is the whole-token column of the hit's `text` (usage hits) or `name` (symbol_search) on its line. A column that cannot be derived keys as `?`. No run produced one. |

The fix pass (2026-09-24) re-ran every probe set with the col-keyed multiset diff. The SAME/DIFF counts, per-probe hit totals and DIFF keys were identical to the earlier `file:line` set-based pass. No probe had a column mismatch or a same-position duplicate.

| Probe set | SAME | DIFF | Every DIFF explained by |
|---|---|---|---|
| flat (`test/matrix/ts-6.0.3`) | 8 | 3 | the backend's implementation filters and its `NotCallable` guard (rows below) |
| oop (`test/fixtures/oop`) | 19 | 5 | the same two causes |
| solution (`test/fixtures/solution`) | 6 | 4 | the same two causes |
| repo root (TS 7 only) | 0 | 11 | Every row is `error on one side`. Backend load refused: `typescript supported range is >=5.6.0 <7.0.0; found 7.0.2 [TsResolution]`. The LSP answered every probe. `LineIndex` returned 23 refs and 23 rename edits, the same set. |

| Tool / LSP method | Result | Detail |
|---|---|---|
| `find_references` / `textDocument/references` (`includeDeclaration: true`) | **Identical** at `file:line:col` in every probe (9/9) | This covers cross-file cases and the solution fixture's `@/app` `paths` alias. |
| `rename_preview` / `textDocument/rename` | **Identical** per-file edit counts (9/9). Positions are not compared, because `rename_preview` returns counts only. | The WorkspaceEdit comes back as `changes` (uri to TextEdit[]), with no resource operations. |
| `find_implementations` / `textDocument/implementation` | LSP returns a **superset** | (a) It includes the queried declaration itself, e.g. `greet` at `index.ts:1:17` and `Base.greet` at `shapes.ts:11:3`. (b) It includes contextually-typed expressions, e.g. the array literal at `use.ts:13:32` for `Shape`. Every hit that both sides report matches at `file:line:col`. The backend strips both on purpose (`src/worker/handlers/navigation.ts:81-85`: `skipSelf` plus a keep-identifier-text filter). The raw semantics match the JS LanguageService, so the host needs the same two filters. |
| `callers_callees` (callers) / `prepareCallHierarchy` + `callHierarchy/incomingCalls` | **Identical** at `file:line:col` on callables (4/4) | Compare `from.selectionRange` (the calling declaration) with the backend's hit. A module-level call is `from` kind 2 (File), line 1. The backend reports the same thing as `kind: module`, line 1. |
| same, non-callable target (`greeting`, `Shape`, `A`, `appName`) | LSP returns `[]` | The backend raises `NotCallableError`. `prepareCallHierarchy` returning empty is the signal a TS 7 backend maps to `NotCallable`. A class (`LineIndex`) does return callers: constructor calls. |
| `symbol_search` / `workspace/symbol` | **Identical** hit multiset at `file:line:col` of the name (6/6) | Kinds are LSP `SymbolKind` numbers (12 Function, 13 Variable). The backend's `const`/`let`/`var` distinction and its `kinds` filter vocabulary cannot be recovered from `SymbolKind` alone. |
| `project_diagnostics` / `textDocument/diagnostic` (pull) | **Identical** at `file:line:col` (oop: TS2322 at `bad.ts:1:14`, message identical) | `diagnosticProvider.workspaceDiagnostics` is `false`, so workspace-wide diagnostics mean one pull per file. |

## Acceptance questions

| Question | Answer (evidence: driver runs 2026-09-24) |
|---|---|
| Response correctness / completeness | On every dual-compile probe, references, call hierarchy, workspace symbol and pull diagnostics matched the backend exactly at `file:line:col`, as multisets. Rename matched on per-file edit counts. Implementation differs only where the backend post-filters. No probe returned an error or method-not-found. |
| Solution-style tsconfig + project references | **The references work, but the project scope is not bounded.** Opening `src/app.ts`, `src/aliased.ts` and `vite.config.ts` loaded both leaves correctly (`tsconfig.app.json` 65 files, `tsconfig.node.json` 64 files). It ALSO loaded ancestor tsconfigs outside the workspace: the worktree root `tsconfig.json` and the primary checkout's `C:/Code-Repo/TSC-Backed-MCP/tsconfig.json`, 406 files each. Memory went to 178 MB (the flat tree uses 52 MB). The backend is bounded by construction: `resolveGraph` walks only the root tsconfig's `references` (`src/core/tsconfig-graph.ts`), and `buildProjects` builds only those (`src/compiler/project.ts:163`). typescript-go has no "load this tsconfig" request. Projects come from opened files, via the nearest config plus an ancestor/reference search. Open: which opened file triggers the ancestor load. It was not isolated here. |
| file/line/text to LSP position (UTF-16) | `general.positionEncodings: ['utf-16']` negotiated `positionEncoding: "utf-16"`. On the astral fixture, the reference for `after` (after two U+1F600) came back at column 39. That is the UTF-16 column; code points would give 37. All 13 probe positions (4 fixture sets + UTF-16 fixture) matched the whole-token `indexOf` column. The backend's `LineIndex` already counts UTF-16 code units (`src/core/position.ts:11`), so the mapping is `{line: line-1, character: tokenStart - lineStart}` with no conversion. Returned URIs look like `file:///c%3A/...`: lowercase drive letter and percent-encoded colon. They must go through `pathKey` before comparing with host paths. |
| Tools needing `typescript/unstable/*` | See the tool map below. There is **no `typeHierarchyProvider`**, and nothing in LSP serves the syntax tree, structured symbol info, or `find_references`' write/type-position classification. |
| Per-workspace process / memory | One native `tsc.exe` per workspace. Working set after probes across both passes: flat 54–58 MB, oop 66–67 MB, repo root 119–122 MB (406 files), solution 181–210 MB (inflated by the ancestor projects above). The backend's forked worker on the same trees used 175 MB, 277–294 MB and 365–377 MB, plus the host process. `initialize` takes 20–105 ms (repo root once 300 ms). The first request takes 30–1330 ms. |
| Go / no-go | **The 2026-09-24 spike supported building a second backend.** See the [TypeScript 7 support decision](#typescript-7-support-decision) for public compatibility. |

## Tool map for a TS 7 backend

| Tool | TS 7 source | Status |
|---|---|---|
| `find_references` | `textDocument/references` | Hits verified. The `w` flag needs `documentHighlight` (Read/Write kinds, per file) or `unstable/sync`. `only: 'type-positions'` needs `unstable/ast`. |
| `rename_preview` → `rename_apply` / `apply_with_verify` / `revert_*` | `textDocument/rename` (+ `prepareRename`: `renameProvider.prepareProvider: true`) | Verified. The WorkspaceEdit feeds the existing host EditPreview pipeline, which is backend-agnostic. |
| `find_implementations` | `textDocument/implementation` + host filters | Verified. Port `skipSelf` and the identifier-only keep. |
| `callers_callees` | `callHierarchy/incomingCalls` / `outgoingCalls` | Incoming verified. Outgoing is declared but was not exercised. |
| `symbol_search` | `workspace/symbol` | Verified. The `kinds` filter degrades to SymbolKind granularity. |
| `project_diagnostics`, `workspace_diagnostics`, `diagnostic_details` | `textDocument/diagnostic`, one pull per file | Verified. Project ownership stays with the host's tsconfig graph. |
| `goto_definition`, `goto_type_definition`, `document_symbols`, `enclosing_symbol` | `definition`, `typeDefinition`, `documentSymbol` (enclosing computed from ranges) | Declared, not exercised. |
| `symbol_info` | `hover` (markdown) | Partial. Structured `kind`/`type`/`signatures`/`doc` need `unstable/sync`. |
| `type_hierarchy` | none (no `typeHierarchyProvider`) | Needs `unstable/sync` (checker base types). |
| `get_syntax_tree` | none | Needs `unstable/ast/*`. |
| `server_info`, `workspace_*` | host | Unchanged. |

## Protocol and process findings

| Finding | Consequence for a backend |
|---|---|
| `shutdown` with `params: null` fails with `InvalidParams: expected no params`. `params` must be omitted. | The client must omit `params` on no-param methods. |
| After `exit`, the server logs `error handling method 'exit': EOF` and exits with **code 1** on every run where it answered `shutdown`. In 2 of 22 first-pass runs and 2 of 10 fix-pass runs (both on the flat tree), `shutdown` got no response within 10 s. The driver then killed it. | Close is a bounded shutdown, then exit, then kill. Exit code 1 is not an error. |
| The server sends requests to the client: `workspace/configuration`, `client/registerCapability` | The client must answer them (null / an array of nulls), or the server blocks. |
| Notifications: `window/logMessage` (verbose, includes project builds), `textDocument/publishDiagnostics` (push, even with pull available) | Drain and ignore them. The project-build log lines are the only view of which tsconfigs were loaded. |
| On Windows, `bin/tsc` is a node launcher that `execFileSync`s `tsc.exe` with inherited stdio. On POSIX it `execve`s. | The driver spawns the native exe by default, and `--via-shim` opts back into the launcher. This avoids an extra node process (45 MB) and samples the right pid. When the launcher was killed in a scratch test, `tsc.exe` still exited, because its pipes closed. The exe path comes from `lib/getExePath.js`, which is **not** in the package `exports`. Resolving `@typescript/typescript-<platform>-<arch>/lib/tsc(.exe)` is equally package-internal. Pin it with a test. |
| LSP line numbering breaks on `\n`, `\r\n` and a lone `\r` (LSP 3.17 spec, text documents). `LineIndex` (`src/core/position.ts:13`) breaks on `\n` only, by design. This comes from the spec and was not exercised: no fixture has a lone `\r`. | A backend must translate lines for files that contain a lone `\r`. The driver uses `LineIndex` numbering. |
| `tsc --lsp` is an unstable, fast-moving surface (7.0.2) | Record `serverInfo.version` in `workspace_status`. Treat method-not-found as a per-tool degradation, not a crash. |

## Sized plan (candidate backlog rows; the orchestrator files them)

| Candidate row | Size | Scope |
|---|---|---|
| `ts7-lsp-client` | M | An `src/` LSP client: framer, lifecycle (bounded shutdown/exit/kill), server-request answers, native-exe resolution with a pinned test, and URI to `pathKey` normalization |
| `ts7-workspace-model` | M | Map `workspace_load` onto LSP. Decide the didOpen strategy (open the root graph's files, or open on demand). Guard or measure ancestor-tsconfig loading (the solution finding). Keep host-side ownership through `resolveGraph`. |
| `ts7-read-tools` | M | references, implementation (port filters), call hierarchy (empty prepare maps to `NotCallable`), workspace symbol, definition/typeDefinition/documentSymbol, pull diagnostics |
| `ts7-rename-pipeline` | S | WorkspaceEdit to `EditPreview`, reusing preview/apply/undo and the diagnostics delta |
| `ts7-unstable-gaps` | M | `type_hierarchy`, `get_syntax_tree`, `symbol_info` detail, and `find_references` `w` / `type-positions` through `typescript/unstable/*` (or `documentHighlight` for `w`) |
| `ts7-version-dispatch` | S | `resolve-typescript.ts` dispatches >= 7 to the LSP backend instead of refusing. Adds a TS 7 tree to `test/matrix`. |

Total: about 5 M-equivalents. `ts7-lsp-client` and `ts7-workspace-model` gate the rest.

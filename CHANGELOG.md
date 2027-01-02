# Changelog

## [Unreleased]

### Added

- Add read-only `test_reference_map` and `test_related_files` for direct static references grouped by test or production file. Both report test-side occurrences, deduplicate across seeing projects and cap after filtering. Replace the default test patterns with positive relative `testGlobs`. Include type, member, destructuring and JS documentation uses, distinct computed member and key references, and import-only sites for pairs without uses. Report partial coverage and failed projects.
- Add read-only `type_coverage` for named variable, parameter, property and callable-return sites, once per physical source under first ownership. Report direct annotations resolving to top-level `any` (including JS JSDoc) separately from inferred `any`, including compiler recovery types in both counts. Return the fraction without `any` or null for zero sites. Cap only locations and report omissions and failed projects.
- Add read-only `find_duplicated_code` for maximal repeated compiler token runs with overlapping UTF-16 ranges. Ignore trivia, preserve identifiers and literal values, normalize physical line endings in tagged raw text and retain recovered spellings. Select one spelling per physical file and keep partners across filters. Cap groups with two locations each plus 500 shared extras and report omitted occurrences.

### Fixed

- Avoid rebuilding unrelated TypeScript services on repeated cross-project queries after eviction. The first query or a change to project inputs can still require discovery builds.

- Close three CodeQL file-system findings: persist undo state through an exclusive 0o600 temp file renamed into a per-user 0o700 directory on POSIX (the default dir is now `tsc-mcp-undo-<uid>` there, so undo history saved by an older build is not picked up once), and stat and read workspace configs and script versions through one open handle instead of re-resolving the path. No tool-surface change.
- Fix TS 7 spike cleanup on Linux and macOS so clean exits report no leftover processes while enumeration failures remain unknown.
- Preserve TS 7 spike diagnostics errors from either backend instead of comparing them as empty results.
- Resolve division operands and regex literals using the workspace compiler when source contains code slashes, including code after comments or hashbangs ended by Unicode or carriage-return line breaks.
- Validate the complete test suite on hosted macOS alongside Windows and Linux.
- Run the complete CI suite deliberately on manual dispatch, without attempting an inapplicable git range.
- State first-in-graph-order ownership explicitly in project diagnostics tool metadata.
- Guard diagnostic related-information limits at five and six entries, including exact omission accounting.

- Validate exact-root path tests against native canonical identity, including aliased temporary directories.
- Fall back to a writable temporary directory when the missing-compiler test fixture encounters a read-only filesystem root.

- Preserve split UTF-8 characters in worker stderr tails and related process consumers.

### Migration — next minor release

- For failures resolving the workspace root during containment checks, match `WorkspaceRootResolutionError` and `[WorkspaceRootResolution]` instead of a bare `Error` or worker `[Unknown]`. The message is unchanged. Restore access to the root or reload from a valid location. See [ADR 0004](docs/adr/0004-error-code-identities.md).

- Match the new code suffix when comparing complete host error strings. The class names and messages are unchanged. The new codes are `WorkerCrash`, `InvalidWorkerHeapLimit`, `WorkspaceLoad`, `UnknownEditId`, `PreconditionDrift`, `PartialWrite`, `RevertConflict`, `RevertFailed`, `UnsupportedEncoding` and `PathEscape`. Both `PathEscapeError` and `RenameOutsideRootError` end in `[PathEscape]`. See [ADR 0004](docs/adr/0004-error-code-identities.md) for recovery steps.

- **BREAKING:** `project_graph` and `module_dependencies` now retain distinct config and compiler paths through linked workspace roots. Refresh cached graph keys. Keep each returned spelling, including `../real/a.ts` or an absolute path when a relative path cannot preserve the identity. Replay a module site with its `project` and its source key in `files`. An exact import-only source can now succeed where aliases were ambiguous. Explicit selection still surfaces failed owners, even across a project filter. See [ADR 0008](docs/adr/0008-graph-address-identity.md).

- **BREAKING:** each `symbol_info` `type` and `signatures` entry is now capped at 4000 UTF-16 units on every supported TypeScript version and ends `… (truncated)` when cut. Strings previously returned whole can be shortened (a signature with a long literal or parameter list, or a long entry in a workspace with `noErrorTruncation`), and the full text is not retrievable through the tool. Within the cap, TypeScript 5.9 and 6.0 no longer elide members (`... 22 more ...`); 5.6 elides members as before; 5.7 and 5.8 are untested. Treat a value ending `… (truncated)` as incomplete. See [ADR 0007](docs/adr/0007-bounded-symbol-info-types.md).
- More failures now carry a class name and `[Code]`; message text is unchanged. New codes: `EmptyGraph` (was `[Unknown]`), `NothingToRevert`, `UnknownApplySequence`, `WorkerNotRunning` and `InvalidChange` (the last four reached clients as `Error: …`). Conflicting rename locations now report `[OverlappingChange]`, and a bad `TS_MCP_MAX_MATERIALIZED_PROJECTS` reports `[InvalidArgument]`. Host-thrown `InvalidArgumentError` and `OverlappingChangeError` now end with their `[Code]`. Clients that match a whole error string, or `Error: ` / `[Unknown]` for these failures, must match the new name and code. See [ADR 0004](docs/adr/0004-error-code-identities.md).

- **BREAKING:** `cap` and `diffLimit` now have maxima, and a larger value is refused with an input validation error: `cap` 500 on the nine read tools and on `rename_preview` (files), `rename_preview` `diffLimit` 100000, and `get_syntax_tree` `cap` 1000 (was 5000). There is no paging, so results past a maximum are not returned by a larger request. Four tools have inputs that narrow the answer: `symbol_search` (`query`, `kinds`), `find_references` (`only`), `project_diagnostics` (`files`, `project`, `severity`) and `get_syntax_tree` (`line`/`endLine`, `depth`). For `document_symbols`, `find_implementations`, `goto_definition`, `goto_type_definition`, `type_hierarchy`, `callers_callees` and `rename_preview`, results past 500 are not retrievable. The result totals still count what was left out. See [ADR 0005](docs/adr/0005-bounded-cap-arguments.md).
- `workspace_load` on a TypeScript outside `>=5.6.0 <7.0.0` now fails as `TsUnsupportedVersionError: … [TsUnsupportedVersion]` instead of `TsResolutionError: … [TsResolution]`. Clients that match `TsResolution` to detect a refused version must match `TsUnsupportedVersion`; `TsResolution` still reports a `typescript` that cannot be resolved or lacks a required API. The message keeps its `typescript supported range is >=…; found …` opening and now adds the fallback (`tsc --noEmit` and text search) and that retrying will not help. See [ADR 0004](docs/adr/0004-error-code-identities.md).
- `type_hierarchy` now refuses a target without a hierarchy with `InvalidArgument` instead of answering with empty `supers` (and, for a member, the implementing members as `subs`). Newly refused: methods and properties, enums and enum members, type parameters, the `constructor` keyword, namespaces, unresolved imports, and functions or values without construct signatures (including instances and values typed `any`). Use `find_implementations` for the implementations of a member. Classes, interfaces, type aliases, constructible values and anonymous classes are still answered. See [ADR 0006](docs/adr/0006-type-hierarchy-target-refusal.md).
- `type_hierarchy` results now always carry `subsTotal`, `subsOmitted` and `truncated`; they were present only when `subs` was capped, so test the value of `truncated`, not its presence.
- The supported package surface is MCP tools, the stdio CLI, and documented configuration. Implementation deep imports are internal, even where JavaScript and declarations are shipped; package exports remain unrestricted. See [ADR 0003](docs/adr/0003-supported-package-surface.md).
- Raw internal `ApplyResult`/`VerifyResult` warnings and `RawWriterResult` input change from `string[]` to `ApplyWarning[]`: ordinary strings or `{ kind: 'unchecked-files'; files: string[] }`. Deep-import integrations should migrate to supported MCP calls. Deliberate unsupported internal callers must distinguish strings from the payload and render its files relative to the workspace before presentation. MCP result warnings remain `string[]` with no schema change; unchecked in-root paths now render relative to the workspace, while external paths retain the existing `external` metadata. This change is scheduled for the next minor release; no version bump is included here.

### Fixed

- Preserve existing build output and report setup steps when a post-merge rebuild lacks a usable local compiler.
- Avoid repeated physical-source resolution that could stall hierarchy and rename requests, retaining per-request aliases and matching edit snapshots.

- Type hierarchy now reports supertypes and transitive subtypes for accepted class values, including bound and anonymous class expressions.
- Agent guidance now discovers and probes semantic tools; the README audit applies the ordinary public-repository budget.

- Keep the private marker when renaming private fields, methods and accessors; private no-op renames are refused.
- Reuse library addresses returned from linked workspaces, and keep rename edits and snapshots consistent across physical aliases.
- Admit developer post-merge builds through the installed Windows machine validation gate and preserve admission/build failures.
- The unresolved-TypeScript test fixture now tolerates unrelated ancestor node_modules directories while checking actual compiler resolution.
- Agent changelog and CI guidance now point to the current direct Unreleased convention and existing workflow.

- Fixed: a workspace root reached through a junction or symlink now yields correct workspace-relative paths for files the compiler spells through the link target (they were cut mid-name), and such hits are ordered as in-root before the result cap.
- Fixed: bounded text (a hit's `src`, a diagnostic message, a worker's stderr tail) is no longer cut inside a surrogate pair.
- CI's docs-only classification now reads raw NUL-terminated paths, so a docs-only diff with a non-ASCII or specially quoted Markdown or `ai_docs/` filename skips the test matrix as intended; an unprovable diff still runs it, and no filename can start a log line.
- `.githooks/post-merge` now exits with the failed build's status and says `dist/` may be stale or incomplete, so whatever runs the hook (`git hook run post-merge`) sees the failure. `git merge` and `git pull` still ignore a post-merge status.
- Fixed: the position resolver no longer reads a division as a regex literal, hiding the identifiers after it, when the `/` follows `of` used as an identifier, a postfix non-null `!` or a trailing-dot number (`1.`); a regex after `export default` is now skipped. An unspaced `!` directly after `)` or `}` now reads as postfix.

- Fixed: `rename_preview` with a `newName` equal to the current name is now refused with `InvalidIdentifier` and stages nothing, instead of returning an `editId` for an empty (or, on a shorthand property, key-duplicating) edit.
- Fixed: a tsconfig whose `references` is not an array of `{"path": string}` objects is now reported as `InvalidTsconfig` for that config (healthy projects keep answering) instead of failing the request with a raw `TypeError`.
- Test suite de-flaked under host load: the refresh-cost racing-write test now triggers its write inside the parse and ages inputs by backdating mtimes (no wall-clock margin); the `npm pack` packaging test has a pack-sized budget plus a child timeout; the real-repo smoke suite moved out of `npm test` into `npm run test:smoke`; and global setup purges scratch dirs a previous run leaked, which had failed the matrix no-stray-dirs check on every later run.

- Every tool now advertises `openWorldHint: false` (the MCP default of `true` told clients this closed-world server might reach external systems), and the tools/list size guard measures the payload a client actually receives through the SDK instead of a hand-built mirror that missed the SDK's schema dialect, its `execution` field and any annotation change; the ceiling is re-baselined to that measured payload (24446 bytes, operator-approved).
- Fixed: `npm run build` now empties `dist/` first (`prebuild`), so output from deleted or renamed sources no longer lingers; a new test fails on any emitted file without a `src/` source. A versioned `.githooks/post-merge` (installed by `npm install`) rebuilds `dist/` after a merge or pull that changes build inputs, so the registered server no longer runs a build older than `main`.
- Fixed: undo records now persist to a session scratchpad outside the repo and survive a server restart, with the sequence counter itself restored so a fresh store never reissues one already handed out.
- Fixed: `FileWriter` writes are now atomic (temp file + rename), so a failed write can no longer truncate the target file.
- Fixed: `document_symbols`, `find_references`, and `goto_definition` now flag files outside the workspace root (`external`/`queriedFileExternal`) instead of silently answering for them with no containment signal.
- Fixed: undo history is now bounded (record count + byte cap, oldest evicted first, evictions reported as a warning) and reverting no longer clones the whole undo stack to read one record.
- Fixed: `rename_preview`'s diagnostics pass no longer blocks other requests to the same workspace's worker — the per-file diagnostics loop now yields to the event loop between files.
- Fixed: `TS_MCP_READONLY` now fails closed — any value other than `0`/`false`/`no`/`off` enables read-only mode, decided by one shared predicate instead of two independent literal comparisons.
- Fixed: a `workspace_load` whose first project listing fails now unregisters the workspace and stops its worker instead of leaving an orphaned live worker behind.
- A failed undo-state persist now surfaces as a warning on the commit/revert result instead of being silently swallowed, matching how worker-invalidation failures are already reported.
- Fixed `normalizePath` mangling Windows roots: UNC paths keep their `//` prefix, `C:/../x` stays absolute (`C:/x`), and a drive-root tsconfig now yields `rootDir: C:/` instead of `C:`, which had silently re-rooted write containment onto the server's cwd.
- `applyChanges` now rejects non-integer, `NaN` and non-finite text-change spans and non-string `newText` before splicing, instead of silently corrupting the result.
- `diagnosticsDelta` now reports the duplicated diagnostics that actually appeared or disappeared — each with its own `start` — instead of repeating the first occurrence's sample N times.
- `capList` now returns a copy on both paths (the untruncated path used to hand back the caller's own array) and reports the effective `cap` plus the `omitted` count; `find_references` surfaces both fields.
- Fixed: reverting an older apply is now refused when a later apply re-wrote the same file back to that apply's pre-edit content — previously the revert silently dropped the undo record, reported success, and left the supposedly-undone edit in the tree with no way to reach it.
- Fixed: UTF-16-encoded source files are now refused at read time with an explicit `UnsupportedEncodingError` instead of a false "changed since preview" drift refusal; the one-text-source invariant is documented as UTF-8-only (reads still work on such files, edits refuse).
- Fixed: `workspace_close`'s description no longer claims it discards undo history — applied edits' undo state survives a close and is restored by loading the same tsconfig again; only un-applied staged previews are dropped. The `readOnlyHint: true` annotation is correct and unchanged, and `ToolDescriptor` now documents what `readOnly` means.
- Fixed: position validation now takes its bounds from the compiler's source snapshot instead of re-reading the file from disk on every request, and an unreadable file reports a cannot-read error instead of the misleading range 0 to 0.
- Script versions are now content-based, so TypeScript reuses the program for deduplicated package copies instead of rebuilding it on every call.
- Vitest hooks now get the same 30 s timeout as tests, removing a load-dependent flake in worker-spawning setup hooks.
- Reverting an edit no longer reports a path-containment refusal as a retryable revert conflict.
- `rename_preview` now reports a `SourceUnreadable` error for an affected file it cannot read, instead of emitting edits and a precondition hash computed against empty text; preview text now comes from the program snapshot the rename spans index rather than a fresh disk read.
- Usage results cap in-root hits before external ones, so external matches can no longer crowd workspace hits out of a capped result.
- workspace_load refuses files that are not TypeScript/JavaScript project configs and resolves a directory to its own tsconfig.json.
- Read tools answer library/import-only program files (flagged external) instead of NoOwner; writers and diagnostics stay owner-only.
- Position tools now refuse a reserved word (`export`, `function`, `class`, ...) as `text` with `SymbolNotOnLine` and list the identifiers on that line, instead of silently acting on the adjacent declaration (`rename_preview` no longer stages a rename of the wrong symbol); `symbol_info` no longer reports the queried keyword as the symbol `name`.
- Tool calls with an undeclared argument (e.g. a misspelled `filter`/`limit`) now return an error naming the unknown key(s) and the valid parameter names instead of silently succeeding with the argument dropped.
- tsconfig reference-cycle detection now uses O(1) path membership, and self, mutual and 3+-hop cycles are pinned by tests asserting the exact ordered cycle path.
- The worker error-code lookup is prototype-safe (an error named `toString`/`constructor` now maps to `Unknown`, not a function), and a table test pins the code of every mapped worker error class.
- The injected-write-handle structural guard now also catches writes through a type alias of `FileHandle`/`WriteStream` and through a generic container annotation such as `Map<string, FileHandle>`.
- A nonexistent file path now fails with a coded `FileNotFound` error naming the resolved path, and a directory path is refused as not a file; neither is reported as `NoOwner`, and `project_diagnostics` no longer lists a typo path in `unchecked`.
- `symbol_search` `includeDeclarations: true` now searches `node_modules` packages (including `@types`) and the compiler default lib, not only project `.d.ts` files (`useState`, `Array` and `Promise` previously returned 0).
- Fixed: workspace-resolution failures (missing, ambiguous, unknown, or no workspace loaded) are now typed errors that carry a stable code (`WorkspaceIdRequired`, `AmbiguousWorkspace`, `UnknownWorkspace`, `NoWorkspaceLoaded`), rendered as `[Code]` like worker errors, and an unknown `workspaceId` now lists the loaded ids.
- `find_implementations` keeps compiler-reported declaration-name spans, including quoted and numeric members. It keeps computed names when the compiler emits the corresponding implementing location.
- callers_callees now points module-level callers at the call site and skips the cross-project scan when only callees are requested.
- get_syntax_tree: the root reports line 1, the node cap is spent breadth-first so later statements are not starved, JSDoc lines resolve to their declaration, and a non-integer line is an InvalidArgument error.
- enclosing_symbol steps over `using`/`await using` prefixes, anchors destructuring and `export default class` lines correctly, and no longer tokenizes the whole file per call.
- Errors that echo agent input (SymbolNotOnLine and others) now truncate it, so one bad `text` no longer produces a 100 KB error.
- Fixed: the position token resolver now recognises regex literals (so quotes, backticks or `//` inside them no longer swallow following code), `\r\n` string line continuations, a leading `#!` shebang, and NBSP/U+FEFF as separators rather than identifier characters. The documented limit is narrowed to a regex directly after `)` or a block `}`.
- `symbol_info` no longer repeats overloads in `type`, renders construct signatures as `new (...)`, and reports a default export's declared name instead of `default`.
- A request on a file of a project whose tsconfig was already broken at load now names that tsconfig in the NoOwner error instead of listing only healthy projects.
- document_symbols now returns symbols in source order, so a capped list is the first N declarations.
- symbol_info at an imported name now reports the imported declaration's kind (e.g. `interface`) instead of `alias`.
- Repairing one broken tsconfig no longer drops another currently broken project from the graph. That project keeps its last-good config, its files still answer `InvalidTsconfig` (not NoOwner), and they stay listed in `unchecked`.
- A broken intermediate tsconfig no longer silently drops the projects below it: its references are still followed when the file is valid JSON, and otherwise the failure states that they are not loaded.
- Repairing a tsconfig so that it creates a project-reference cycle no longer breaks every fan-out; the cycle is reported in `failed` and requests keep answering.

### Changed

- **Breaking change in the next minor release.** `workspace_load` and `workspace_status` now report `failed[].project` relative to `rootDir` for configs inside the workspace. Resolve relative values against the response’s `rootDir`. Keep absolute paths for external configs unchanged. See [ADR 0009](docs/adr/0009-workspace-failure-paths.md).
- **Next minor release — protocol correction:** Unknown tools (including tools hidden in read-only mode) and malformed `tools/call` parameters that pass generic JSON-RPC validation now return JSON-RPC `-32602`. Clients should catch protocol errors for these cases and use `tools/list` to discover available tools. Tool argument-validation and execution failures continue returning `isError` results. See [ADR 0002](docs/adr/0002-mcp-protocol-error-shapes.md).
- **BREAKING:** `find_references`/`rename_preview` now search every sibling project whose program can see the queried file, not just its owner; `find_references` reports `projects` (was `project`).
- **BREAKING:** **BREAKING:** `document_symbols` results are now capped (optional `cap`, default 100) and report the true total; import and re-export bindings (navigation-tree `alias` items) are omitted from `symbols` and counted in `importsOmitted`.
- **BREAKING:** position tools (`find_references`, `goto_definition`, `rename_preview` and every new one) take `file` + `line` + `text` (+ `occurrence`) instead of a character offset, accept workspace-relative files, and return hits grouped by relative file as `{line, text, src}` (default cap 100). `document_symbols` items are `{name, kind, line, text}` (was `start`). `rename_preview` lists affected files workspace-relative (its diff headers stay absolute).
- rename_preview diff headers name files workspace-relative instead of by absolute path.
- Fan-out requests re-read a tsconfig only when a stat shows its config files or globbed dirs changed; new files and broken/repaired tsconfigs still register.
- An unknown editId error now says whether the preview was evicted, already consumed, or never issued.
- rename_preview reports diff size in the same unit as diffLimit and never truncates inside a surrogate pair.
- Deduplicated the root-containment check and workspace teardown in Runtime (no behavior change).
- Programs sync at most once per request: `project_diagnostics`, `workspace_diagnostics` and `find_references only:"type-positions"` no longer re-stat all program files per file or hit.
- `normalizePath`'s relative and drive-relative branches are pinned by tests, and its rooted-ness check is computed once in `splitRoot`.
- The rename-edit builder types its LanguageService argument structurally instead of `any`, so the strict typecheck covers its compiler calls.
- The backlog-sweep addenda's hotspot sizes and CHANGELOG convention note now match the repository.
- The UTF-8 BOM constant is written as a `\uFEFF` escape instead of a raw invisible character.
- tools/list is about 13% smaller: the `$schema` URI, safe-integer bounds and `execution` field are no longer sent, with no descriptions or annotations lost; repeated workspace field text is shared in source; ceiling lowered to the measured size.
- Every tool input now carries a description (workspace_close, rename_apply, apply_with_verify and revert_apply_by_sequence had bare params), enforced by a structural test; the revert tool's comment no longer claims undo is memory-only.
- Smoke tests now assert non-vacuous find_implementations and whole-workspace project_diagnostics answers on real repos.
- **BREAKING:** Writer results (`rename_apply`, `apply_with_verify`, `revert_last_apply`, `revert_apply_by_sequence`) now list `files` workspace-relative, with out-of-root files in `external`. `diagnosticsDelta` / `addedDiagnostics` entries use `{file, line, character, code, message}` instead of absolute `file` + raw `start`, so they chain into `diagnostic_details`.

### Maintenance

- ci: the suite now also runs on `ubuntu-latest` (Windows + Ubuntu matrix). The 4 win32-only tests were made portable (apply-failure injects a read-only directory on POSIX, case-folding dedup gets a POSIX twin, the unresolvable-scratch dir falls back to tmpdir). The required `gate` check always runs and passes only for a proven docs-only change or a fully green matrix.
- docs: scaffold ai_docs/README, architecture, runtime, workflow and .ai-doc-audit.md; flag stale Task 5/7/10/11 plan snippets against the 2026-09-21 Amendments
- Added a Runtime-level integration test covering undo-state persistence and restore across a simulated server restart.
- Structural guards now detect writes through `child_process` and through injected file handles or write streams, `FileWriter` re-exports from an allow-listed module, and tool descriptors built by a helper instead of a literal `name`/`readOnly` pair.
- Removed `server_info`'s dead `handler()` indirection; the tool now has a single entry point in `run()`.

### Added

- Added: `apply_with_verify` — applies a rename and automatically reverts it (reporting a no-op) if the change introduces a new diagnostic, instead of leaving a broken tree applied.
- Worker-side errors now cross the IPC boundary with their class name and a structured `WorkerErrorCode`, and are re-thrown host-side as typed `WorkerRemoteError`s, so clients can tell `NotRenameable` from `InvalidIdentifier`, `NoOwner` and a TypeScript-internal failure.
- 11 read tools (24 in total): `find_implementations`, `goto_type_definition`, `type_hierarchy`, `callers_callees`, `symbol_search`, `symbol_info`, `enclosing_symbol`, `project_diagnostics`, `workspace_diagnostics`, `diagnostic_details`, `get_syntax_tree`; `find_references` gains `only: writes | type-positions`; `workspace_status` reports worker health (liveness, queued requests, TypeScript version).
- Broken tsconfigs are attributed (`InvalidTsconfig`, names the path): fan-out results list the failing project in `failed` and still answer from the healthy ones; a request owned by the broken project throws.
- Structural guards for the read surface: tool descriptions at most 400 characters, a `tools/list` size ceiling, registry parity between tool `workerKind`s and worker handlers, and no bare `throw new Error` under `src/worker/handlers/`; a contract table runs every read tool on TypeScript 5.6.3, 5.9.3 and 6.0.3.
- GitHub Actions CI runs `npm run typecheck && npm test` on every pull request to main.
- package.json declares the supported Node range and the test setup fails clearly outside it.
- Workers now cap materialized LanguageServices (`TS_MCP_MAX_MATERIALIZED_PROJECTS`) and evict the least-recently-used project at request boundaries; projects backing an outstanding `rename_preview` editId stay pinned until it is applied or dropped.
- Opt-in layer-5 smoke test (`TSC_MCP_SMOKE_APPLY=1`): a `rename_preview` then `rename_apply` then `revert_last_apply` round-trip on TradeWise in a disposable worktree with junction-grafted `node_modules`/`.next`, proving the primary checkout untouched.
- The server now returns `instructions` on initialize: pass an absolute tsconfig to `workspace_load`, the workspaceId rule, the preview -> apply -> revert flow, and ast-grep for structural search.
- Added: publishable npm packaging (`bin`, a `files` allow-list, a `prepack` build, MIT `LICENSE`) and Claude Code plugin manifests (`.claude-plugin/plugin.json`, `marketplace.json`, `mcp.json` launching a version-pinned `npx -y tsc-backed-mcp@<version>`), plus `SECURITY.md`/`CONTRIBUTING.md` and a packaging test that locks the pack file list and version lockstep.
- Each worker now runs with `--max-old-space-size` (default 4096 MB), configurable with `TS_MCP_WORKER_MAX_OLD_SPACE_MB`.
- TS 7 backend spike: `scripts/ts7-lsp-spike.mjs` drives a workspace's own `tsc --lsp` and diffs it against the current backend; findings and go/no-go in `ai_docs/design/2026-09-24-ts7-lsp-spike.md`.

### Security

- Workers no longer serve the test-only `boom`/`crash` request kinds unless `TS_MCP_DEBUG_KINDS=1` is set; production workers answer them as unknown.

### Removed

- Removed the unused `Runtime.read` raw pass-through and its `#flagExternal` helper; tests now go through `Runtime.query`, and read-containment tests assert the tool-layer `queriedFileExternal`/`external` flags.

# TSC-Backed-MCP — design spec

<!-- purpose: Validated design for a TypeScript semantic-analysis + refactoring MCP server. Terminal artifact of /brainstorm-red; input to writing-plans. -->

| Item | Value |
|---|---|
| Status | Design approved 2026-09-21; hardened against cold adversarial review (26 findings, all accepted) |
| Repo | `C:/Code-Repo/TSC-Backed-MCP` (new, private) |
| Runtime | TypeScript on Node 24 (v24.19.0 verified) |
| Transport | MCP stdio |
| Author path | `/brainstorm-red` → `superpowers:brainstorming` → cold review cycle 0 |

## Problem

Measured 2026-09-21 across `C:/Code-Repo` (PowerShell file enumeration; `du` undercounts on this volume and was not used):

| Language | Lines | Files | Semantic tooling today |
|---|---:|---:|---|
| C# | 1,556,199 | 7,012 | Roslyn-Backed-MCP (~180 tools) |
| **TS/TSX** | **280,390** | **1,546** | **none** — ast-grep structural only |
| Rust | 239,175 | 484 | none (separate follow-on server, out of scope here) |
| Python | 127,649 | 607 | Jedi-Py-MCP (56 analysis / 75 refactoring) |

TS/TSX is 12.5% of the fleet's 2,235,374 code lines and has zero semantic access.

**What v1 solves:** `/refactor-audit` routes C# via Roslyn and Python via Jedi, but TS/JS through "the built-in toolchain" — already the degraded path in the repo's own tooling. v1 closes that completely.

**What v1 partially serves:** the doc-audit Code Map collapses large frontends into single rows. `TradeWise/ai_docs/architecture.md` gives the C# backend 6 rows plus full Roslyn semantics, and its **112,304-line frontend exactly 1 row** (`| Frontend | frontend/ | Next.js 16 App Router… |`). v1 supplies the inputs; consuming them is a doc-audit change (§ Consumers).

**v2 motivation, not a v1 goal:** a change crossing the C#↔TS API boundary is semantically traceable on the C# side only. The component that would fix this is deferred (§ Non-goals), so it is recorded here as motivation rather than as a problem v1 claims to solve.

### Target repos (verified)

| Repo path | TS lines | Installed `typescript` | tsconfig shape | `strict` |
|---|---:|---|---|---|
| `TradeWise/frontend` | 112,304 | 6.0.3 | flat; root `include` (6 entries) | true |
| `DotNet-Firewall-Analyzer/client` | 63,412 | 5.9.3 | **solution-style**: root has 2 `references`, no own files | unset at root |
| `DotNet-Network-Documentation/frontend` | 52,781 | 6.0.3 | **solution-style**: root has 2 `references`, no own files | unset at root |
| `dbhub` | 40,264 | — | *(local checkout removed 2026-09-21; re-clone before targeting)* | — |
| `IT-Chat-Bot/src/web` | 13,175 | 5.6.3 | flat; root `include` (1 entry) | true |

Two facts drive the architecture: **three distinct TS versions spanning a major boundary (5.6.3 / 5.9.3 / 6.0.3)**, and **two of four repos use project references**, where `ts.createProgram` on the root yields an empty program.

## Goal / non-goals

**Goal.** Compiler-grade semantic analysis and formatting-preserving refactoring over TS/TSX in these repos, at the capability depth of the existing two servers.

**Non-goals.**

- Tool-count parity with Roslyn's ~180. Roughly a third of that surface (MSBuild properties, pragma suppression, central package versions) has no TS analogue; chasing the number means padding. Target 72 tools at *capability* parity for the stated gap.
- **Test execution.** Roslyn's `get_test_coverage_map` runs tests via coverlet — a process runner, not compiler analysis. A TS analogue would mean detecting and driving vitest/jest/c8, which the goal does not cover. `get_test_coverage_map` and `test_impact_select` are therefore **not in v1**; the two static test tools remain.
- **Structural search.** ast-grep is already on PATH and covers TS structurally. `structural_search` would re-implement an existing capability; the server's instructions will name ast-grep as the structural route instead.
- The Rust server on the `ra_ap_*` crates — planned follow-on, separate spec.
- The C#↔TS contract tool (matching ASP.NET endpoints/DTOs against generated clients such as `DotNet-Firewall-Analyzer/client/src/api/generated/types.gen.ts`, 3,643 lines). Highest-novelty item available and deliberately deferred to v2: it needs both compilers cooperating and this read surface proven first.

## Locked decisions

| # | Decision | Rationale |
|---|---|---|
| 1 | v1 ships analysis **and** mutations | Operator chose the full surface over analysis-first; depth bar is the existing servers. |
| 2 | Raw compiler (`Program`/`TypeChecker`) for reads; **`LanguageService` for all writes** | The TS transform API reprints nodes and does not preserve formatting, unlike Roslyn's trivia model. LanguageService returns surgical `FileTextChanges`. |
| 3 | Load each workspace's **own** `typescript` | Analysis and emitted edits must match what the project actually compiles with. Mirrors Roslyn-Backed-MCP's use of `MSBuildWorkspace` (project's own SDK). Refuse when absent or below floor — never silently fall back. |
| 4 | Project-per-tsconfig; **lazy** materialization; file→project auto-routing | Solution-style roots make a single merged program wrong. Mirrors tsserver's ConfiguredProject model. |
| 5 | **Single** tool surface, Roslyn-style | Operator chose this over a Jedi-style dual profile. Accepted cost: full surface in context every session, and read-only safety becomes a property of the tools rather than of what is loaded — addressed in § Preview/apply. |
| 6 | **One worker process per workspace** | An in-process compiler means an OOM or an internal TypeScript `Debug Failure` kills the stdio host and every loaded workspace. Isolation bounds the blast radius to one workspace and makes the 112k-line memory ceiling per-worker. |

## Architecture

Five modules. `core`/`compiler`/`tools`/`host` mirror Roslyn-Backed-MCP's Core/Roslyn/Host split; `analysis` was added in review.

| Module | Owns | May import `typescript`? |
|---|---|---|
| `core/` | Workspace + project model, file→project routing, result shapes, edit/diff/file-operation types | No |
| `compiler/` | Sole code touching a loaded compiler: `LanguageService` adapter, `TsApi` port, a compiler-neutral node/graph model exposed to `analysis/` | **Dynamically only** |
| `analysis/` | AST/graph algorithms: metrics, duplication, circular imports, type coverage, unused symbols, layer violations | No — consumes `compiler/`'s neutral model |
| `tools/` | Tool definitions: validate input → call core/analysis/compiler → shape result | No |
| `host/` | Worker supervision, stdio server, tool registration, transport | No |

`analysis/` exists because the computed read tools are real algorithms and, without it, the highest-algorithm-density code in the project had no owning module: `tools/` may not import `typescript`, `compiler/` was adapters only, and `core/` holds workspace/edit types.

### The `TsApi` port (load-bearing)

`compiler/` MUST NOT contain a static `import ts from 'typescript'`. A static import binds the *server's* TypeScript and silently defeats decision 3 — every result would come from the wrong compiler while appearing correct.

Instead the server declares a narrow hand-written `TsApi` port naming only the compiler surface it uses. One adapter satisfies it from a dynamically-resolved instance.

**The `TsApi` member list is derived from the installed `typescript.d.ts`, never from LSP or Jedi vocabulary.** Review caught `prepareRename` in an earlier draft — that name exists in LSP, not in the TS `LanguageService` (the API is `getRenameInfo`). Because the port is validated member-by-member at load, a wrong member name fails every `workspace_load`.

**`SyntaxKind` containment.** The `analysis/` algorithms need full AST traversal, and `SyntaxKind`'s *numeric* values shift between TS releases. So the adapter re-exports the loaded instance's `SyntaxKind` and its `ts.is*` predicates, and algorithms refer to kinds **by name only, never by numeric value**. A layer-3 test asserts the named kinds `analysis/` depends on resolve on all three TS versions.

Enforced by structural tests, not doc comments: **no static `typescript` import outside the compiler adapter**, and **no numeric `SyntaxKind` literal anywhere in `analysis/`**.

### Rejected alternative: tsserver as a child process

Spawning the workspace's own `node_modules/typescript/lib/tsserver.js` would supply project-per-tsconfig, solution-style references, file→project routing, incremental staleness, plugin loading (TradeWise declares `plugins: [{ name: "next" }]`), process isolation, and every write API named here over a stable JSON protocol — replacing the `TsApi` port and its three-version validation burden.

**Rejected because the tsserver protocol exposes no `TypeChecker`.** The computed read tools — `get_complexity_metrics`, `get_coupling_metrics`, `get_cohesion_metrics`, `find_duplicated_code`, `find_circular_imports`, `type_coverage`, `find_unused_symbols`, `check_layer_violations` — need type-level and whole-program AST access that the protocol does not offer. That set *is* the depth bar separating this from a thin LSP wrapper, so a design that cannot reach it fails the stated goal.

A hybrid (tsserver for writes/navigation, in-process for checker reads) was also rejected: it means two models of the same program, with two caches and two invalidation paths that can disagree — the same objection that ruled out a ts-morph/raw split at substrate selection.

Decision 6's worker-per-workspace isolation recovers tsserver's process-isolation benefit without giving up checker access.

## Workspace & project model

### Load contract

`workspace_load(path)` takes a **concrete absolute path to a `tsconfig.json`**. Never omitted, empty, or a bare directory. This mirrors the constraint `~/.claude/CLAUDE.md` already imposes on Roslyn's `workspace_load`, where a null path triggers an unwanted interactive elicitation form.

`workspace_load` returns a **`workspaceId`**.

### Compiler resolution

Resolve via Node resolution from the tsconfig's directory — `require.resolve('typescript', { paths: [tsconfigDir] })` — not a fixed `<dir>/node_modules/typescript` probe. A fixed probe misreports hoisted-monorepo and pnpm layouts as "not installed" even when the project resolves `typescript` correctly. On failure the error prints the resolution chain attempted.

A **test-harness-only** `typescriptPath` override exists for layer-5 fixtures (§ Testing). It is not a fallback: production paths refuse rather than substitute.

### Three stages

| Stage | Work | Cost |
|---|---|---|
| Resolve | `readConfigFile` + `parseJsonConfigFileContent`, then follow `references` recursively into a project graph | config parse only |
| Register | Record per project: path, parsed options, config-derived `fileNames`, TS version | negligible |
| Materialize | Create `DocumentRegistry` + **`LanguageService`** | expensive — lazy, on first touch |

**Materialize the `LanguageService` only.** `Program` and `TypeChecker` for reads come from `languageService.getProgram()`. Creating a standalone `Program` alongside would double type-check time and memory on a 112k-line frontend, and — because a `Program` is immutable — would leave the raw `Program` stale exactly when the LanguageService rebuilt incrementally.

### Workspace and project routing

Two levels, both explicit, neither guessing:

| Level | Rule |
|---|---|
| **Workspace** | Mutating tools **require** `workspaceId`. Reads may omit it only when exactly one workspace is loaded. This is Roslyn's rule verbatim. |
| **Project** | A project **owns** a file when that file appears in the project's own config-derived `fileNames`. |

Ownership deliberately does **not** count files pulled in transitively as imports: a shared type imported by both `tsconfig.app` and `tsconfig.node` would otherwise match both projects and routing would be a coin flip.

| Case | Behavior |
|---|---|
| Exactly one owner | Route to it; materialize on demand |
| Two or more owners | The **first in workspace graph order** owns it (`core/ownership.ts` `ownerMap`, one rule for every tool). *Amended 2026-09-23 (S1 fix wave):* the original "error; pass an explicit `project`" was a dead end, since no tool takes `project`; a documented deterministic order is not a guess. |
| No owner | **Error** naming the workspace's registered projects |

Silent guessing is the designed-out failure mode: a wrong-project answer is indistinguishable from a right one at the call site, and with mutations in scope it emits edits type-checked against the wrong `lib`.

### Staleness

There are no "open files": the disk changes between calls, including from this server's own applies, peer sessions and worktrees. The `ScriptSnapshot` host versions each file by `mtime + size`, checked on demand. A changed file bumps its version and the LanguageService rebuilds incrementally. A changed `tsconfig` re-resolves the graph. No caller needs a pre-emptive reload — the analogue of Roslyn MCP's auto-reload-on-stale.

Reads are snapshot-consistent **within** a call, not across calls. Two tools called in sequence may legitimately disagree if the disk moved between them.

### Lifecycle, eviction, memory

Surface: `workspace_load`, `workspace_list`, `workspace_status`, `workspace_close`. (`workspace_status` matches Roslyn's name; an earlier draft used `workspace_info`.) `workspace_status` records the resolved TS version and resolution chain per project — the evidence for decision 3.

Materialized projects are LRU-capped with explicit eviction. **A project with an outstanding `editId` is pinned and never evicted** — evicting it would invalidate a preview the caller still holds.

Memory bounds: one worker per workspace (decision 6), lazy materialization, LRU eviction, `workspace_close`, and a documented `--max-old-space-size` per worker.

## Tool catalog (72 = 41 read/lifecycle + 31 mutating)

Naming follows Roslyn-Backed-MCP wherever a genuine equivalent exists.

> **Amendment (S1, 2026-09-23)** — `ai_docs/design/2026-09-23-s1-read-surface-design.md` governs the read surface. Changes to this catalog: (1) removed as separate tools, capability preserved: `get_source_text` (agent Read), `compile_check` (`project_diagnostics` `files`), `workspace_health` (`workspace_status`), `type_info` + `signature_help` (`symbol_info`), `find_overrides` (`find_implementations`), `find_property_writes` + `find_type_usages` (`find_references` `only`); the catalog is 64 tools, not 72. (2) `semantic_grep` is deferred to slice S2. (3) Position tools take `file` + `line` + `text` (+ `occurrence`), not an offset. (4) Results are grouped by workspace-relative file as `{line, text, src}` with a default cap of 100. Everything below that this note does not contradict stands.

### Read + lifecycle surface (41)

| Category | Tools |
|---|---|
| Lifecycle | `workspace_load`, `workspace_list`, `workspace_status`, `workspace_close` |
| Navigation | `goto_definition`, `goto_type_definition`, `find_references`, `find_implementations`, `symbol_search`, `symbol_info`, `document_symbols`, `enclosing_symbol`, `type_hierarchy`, `callers_callees`, `find_overrides` |
| Types | `type_info`, `signature_help`, `type_coverage` |
| Diagnostics | `compile_check`, `project_diagnostics`, `workspace_diagnostics`, `diagnostic_details` |
| Structure | `module_dependencies`, `project_graph`, `check_layer_violations`, `find_circular_imports` |
| Metrics | `get_complexity_metrics`, `get_coupling_metrics`, `get_cohesion_metrics` |
| Hygiene | `find_unused_symbols`, `find_unused_imports`, `find_duplicated_code` |
| Tests | `test_reference_map`, `test_related_files` |
| Search | `semantic_grep`, `find_type_usages`, `find_property_writes` |
| Source | `get_source_text`, `get_syntax_tree` |
| Diagnosis | `server_info`, `workspace_health` |

`server_info` / `workspace_health` mirror the Roslyn tools the existing `workspace-health` skill depends on, so a confused session has the same recovery path for TS that it has for C#.

`check_layer_violations` reuses **Jedi-Py-MCP's layer-rule format** rather than inventing a syntax.

### Mutating surface (31 tools)

**14 paired operations** — each exposes `_preview` and `_apply`, giving 28 tools:

`rename` · `organize_imports` · `code_fix` · `fix_all` · `refactor` · `extract_method` · `extract_variable` · `move_file` · `add_import` · `remove_unused_imports` · `format_document` · `format_range` · `text_edit` · `multi_file_edit`

The last two are named `text_edit` / `multi_file_edit` (not `apply_text_edit` / `apply_multi_file_edit`) so that pairing yields `text_edit_preview` / `text_edit_apply` cleanly instead of the nonsensical `apply_text_edit_apply`.

**3 standalone tools:** `revert_last_apply` · `revert_apply_by_sequence` · `apply_with_verify`

`refactor` is the generic passthrough over `getEditsForRefactor`: it lists the refactors TypeScript offers at a position and applies a named one. `extract_method` and `extract_variable` are **named conveniences over that same mechanism**, not separate implementations — they exist because they are the two used constantly and because a named tool is discoverable where a generic one is not.

`rename_preview` calls **`getRenameInfo`** first, so "this position is not renameable" is a clean answer rather than an empty edit set, and binds `findRenameLocations`'s non-deprecated `UserPreferences` overload.

`move_file` wraps `getEditsForFileRename`, which fixes up every importer — the most tedious manual edit in these codebases. It emits both text edits **and** a file operation (§ Preview/apply).

### The two TS-specific additions

| Tool | Why it earns its place |
|---|---|
| `type_coverage` | `DotNet-Firewall-Analyzer/client` and `DotNet-Network-Documentation/frontend` both leave `strict` unset at the tsconfig root. An `any`-density audit reports where the type system is lying. No C# analogue. |
| `find_circular_imports` | ES module cycles are a common, real React failure mode. No C# analogue. |

## Preview/apply contract

This section carries the safety weight that decision 5 removed from the tool surface.

### Two calls, with an optimistic-concurrency guard

```
X_preview(args) -> {
  editId,                    // opaque, session-scoped
  workspaceId,
  fileChanges: [{ fileName, textChanges: [{ span, newText }] }],
  fileOperations: [{ kind: 'rename'|'create'|'delete',
                     from?, to? }],
  diff,                      // unified
  affectedFiles,             // union of fileChanges + fileOperations paths
  preconditions: { <file>: <sha256 of current content> },
  diagnosticsBefore          // scope per verifyScope, default affectedFiles
}

X_apply({ editId }) ->
  re-hash every file in preconditions
  ANY mismatch -> refuse, name the drifted files, discard editId
  else apply fileOperations + splice textChanges, then re-diagnose
```

`X_apply` replays exactly the previewed edits; it does **not** recompute. Recomputing would let the applied change silently differ from the reviewed one. Replaying blindly would corrupt a file someone else touched. The precondition hash makes "exactly what you previewed, or a clean refusal" true — and with peer sessions and worktrees sharing these repos, preview→apply drift is a real event.

### Edit kinds and the splice invariant

Review found the original splice-only invariant self-contradictory: `move_file` performs a filesystem rename that no splice can express, and caller-supplied edits do not originate from the LanguageService. Corrected:

| Kind | Origin | Applied as | Bound by the "LanguageService-derived" test? |
|---|---|---|---|
| Text change | LanguageService `FileTextChanges` | Surgical splice, sorted **descending by span** per file | Yes |
| File operation | LanguageService (`getEditsForFileRename`) or caller | `rename` / `create` / `delete` on disk | Yes for LS-derived |
| Caller edit | `text_edit` / `multi_file_edit` | Splice, same ordering rule | **Exempt — explicit escape hatch** |

The narrowed invariant: **every LanguageService-derived text edit is applied as a splice, and the transform API is never used for mutations anywhere in the server.** `text_edit` / `multi_file_edit` are the documented caller-edit escape hatch and are exempt from the origin test — but not from the precondition, path-bound, undo or verification rules.

The undo record stores pre-edit content for changed files **and the inverse of every file operation** (a `create` inverts to a delete, a `rename` to the reverse rename, a `delete` to a restore from recorded content). The path bound reads: apply never touches a path absent from `affectedFiles`, and never a path outside the workspace root.

### Verification and undo

- `apply` returns a `diagnosticsDelta` against `diagnosticsBefore`.
- **Diagnostic scope:** semantic diagnostics for `affectedFiles` by default, with an opt-in `verifyScope: 'project'`. Whole-project diagnostics on a 112k-line program run seconds-to-minutes and would silently change the cost model of every preview; affected-files-only can miss cross-file breakage, so the choice is the caller's and explicit.
- **Diagnostic identity** for delta computation is `code + message + file`, **position-insensitive** — an edit shifts positions, so a position-sensitive comparison would report every downstream diagnostic as new and make `apply_with_verify` revert almost everything.
- `apply_with_verify` auto-reverts when any *new* error appears, making the failure mode a no-op rather than a broken tree.
- Each apply records a sequence number plus the undo record above, stored in the **session scratchpad, never inside the repo** (per the operator's scratch-outputs rule). `revert_last_apply` / `revert_apply_by_sequence` unwind it.

### Recovering the traded-away read-only guarantee

| Mechanism | Effect |
|---|---|
| **MCP tool annotations** | Every tool declares `readOnlyHint` / `destructiveHint`, as Roslyn already does per-tool. This makes read-only-ness a property of the tool *at the protocol level*, which clients and the existing `mcp-surface-audit` command already consume. A structural test asserts `_apply` and `revert_*` are the only tools with `readOnly: false`. |
| Single `FileWriter` chokepoint | All disk writes and file operations funnel through one module. A structural test asserts no module outside `*_apply` / `revert_*` imports it. |
| `TS_MCP_READONLY=1` | `FileWriter` throws on every call **and non-read-only tools are dropped from `tools/list`**, so a read-only session cannot even see a mutating tool. Gives `/refactor-audit` the hard guarantee a read-only profile would have provided, with no second registration to maintain. |

## Error handling & failure modes

### Compiler load — validate eagerly, fail attributably

| Failure | Response |
|---|---|
| `typescript` unresolvable from the tsconfig dir | Refuse; print the Node resolution chain attempted and `npm install` as remediation |
| Version outside the supported range (**`>=5.6.0 <7.0.0`**) | Refuse; name the range and the found version |
| `createLanguageService` absent from the loaded module | Refuse **at `workspace_load`** — the classic API is missing entirely |
| `TsApi` member missing on a constructed `LanguageService` | Refuse **at `workspace_load`**, listing the missing members |

The last two rows are the important ones. Checked lazily, an API change surfaces as an obscure failure inside an unrelated tool several calls later. Validating the port at load makes version drift immediately attributable. Validation must probe a **constructed `LanguageService` instance** (a minimal stub host is sufficient), not merely the presence of the factory — the classic API exposes these members on instances, so a factory-presence check validates nothing.

**Supported range is `>=5.6.0 <7.0.0`.** The tested matrix is 5.6.3 / 5.9.3 / 6.0.3, and 5.6.3 is the lowest version any target repo installs. A lower floor would claim 5.0–5.5 support that nothing verifies — exactly the "claimed, not proven" gap decision 3 exists to close.

**The ceiling is not arbitrary.** Verified 2026-09-21 against the installed package: `typescript@7.0.2` exports **two keys total**, with `./unstable/{sync,async,fs,proto,ast,...}` export subpaths. `createLanguageService`, `createProgram`, `sys`, `readConfigFile` and `ScriptSnapshot` are all `undefined` — TS 7 is the native Go port with a wholly different API, not an incremental revision. Under decision 3, a target repo upgrading to 7.x would load a module carrying none of the `TsApi` surface. All four current targets are 5.6–6.0, so the substrate choice holds for v1's stated scope; the ceiling exists so that changing turns into an attributable refusal at load rather than a confusing failure several calls in. Supporting TS 7 would be a separate substrate decision, not a version bump.

### Worker isolation and compiler crashes

Each workspace's compiler runs in its own worker process (decision 6).

| Failure | Response |
|---|---|
| Compiler throws (`Debug Failure`, assertion) | Per-call try/catch in the worker surfaces it as an attributable tool error naming the workspace, project and tool; the worker survives |
| Worker OOM or hard crash | Host detects exit, marks that workspace unloaded, returns an actionable error; **other workspaces are unaffected** |

A try/catch alone would not have covered OOM, which terminates the process regardless — which is why isolation is a decision rather than a mitigation note.

### Project resolution

- Unparseable `tsconfig` → surface TypeScript's own diagnostics verbatim, not a paraphrase.
- Solution-style root resolving to zero projects → error, not an empty success.
- **`tsconfig` reference cycles** → detected and refused at resolve time. Built in deliberately: the operator's sweep engine hit this class recently (`ad22113`, rejecting `dependsOn` cycles), and a cycle reaching the compiler produces a far worse message.

### Mutation failures, increasing severity

| Failure | Response |
|---|---|
| Not-applicable vs failed | `getRenameInfo` runs before `rename_preview`, so "this position is not renameable" is a clean answer, not an empty edit set |
| Precondition drift | Refuse; name the drifted files |
| **Partial write mid-apply** | Revert already-written files and already-performed file operations from the undo record; report a **failure, not a partial success**. A half-edited tree is worse than either outcome. Windows makes this concrete — ACL denials and lock conflicts are routine on this machine. |

### Result caps

`find_references` on a widely-used React hook can return thousands of hits. Every list-returning tool takes a cap and, when it truncates, says so explicitly with the true total. A silent partial list would quietly corrupt an audit's conclusions.

## Consumers

| Consumer | Uses | Change needed there |
|---|---|---|
| `/refactor-audit` | The read surface, replacing its "built-in toolchain" TS path | Route TS/TSX here; set `TS_MCP_READONLY=1` |
| doc-audit Code Map | `project_graph` + `module_dependencies` to enumerate frontend domains instead of collapsing them into one row | A doc-audit change, tracked separately — v1 supplies the inputs only |
| `mcp-surface-audit` | Tool annotations (`readOnlyHint` / `destructiveHint`) | None — consumes the standard seam |

## Testing strategy

### Red-first (specified test-first)

| Component | Trigger |
|---|---|
| `TsApi` port validation + dynamic resolution | Validates an external artifact; branches on version shape |
| tsconfig resolution + reference graph | Parsing; graph algorithm with cycle detection |
| **File→project ownership routing** | Branchy, explicit edge cases; subtlest logic in the design |
| Workspace-level routing (`workspaceId` required/optional rule) | Branchy trust-boundary rule |
| Staleness versioning (`mtime + size`) | State transitions; same-mtime-different-size boundary |
| **Edit application (descending splice)** | Sort + splice algorithm; adjacent, overlapping, zero-length, multi-file spans |
| **File-operation application + inversion** | rename/create/delete with undo inverses; interacts with the path bound |
| Precondition hashing + drift refusal | Trust-boundary validation across a preview→apply lifecycle |
| `diagnosticsDelta` computation | Branchy set difference; cases: shifted-same, new-same-code, removed |
| Undo stack + partial-write revert | State machine with failure paths |
| LRU eviction | Lifecycle state machine; the evict-while-`editId`-outstanding case |
| Workspace-root path validation | Trust boundary: normalization, `..`, symlink/junction, Windows case-insensitivity, drive-letter case |
| Result caps / truncation | Boundary at cap and cap+1 |
| `FileWriter` chokepoint + `TS_MCP_READONLY` | Trust boundary |
| Computed read tools: `get_*_metrics`, `find_duplicated_code`, `find_circular_imports`, `type_coverage`, **`find_unused_symbols`**, **`check_layer_violations`**, **`semantic_grep`** | Real algorithms. `find_unused_symbols` needs a whole-program export-reachability scan (TS diagnostics cover only locals); `check_layer_violations` parses a rule set and matches import edges; `semantic_grep` is tokenizer-plus-regex excluding string/comment matches. |

Highest-consequence: **ownership routing** (a wrong answer is indistinguishable from a right one and emits edits checked against the wrong `lib`) and **the splice algorithm** (an off-by-one corrupts source files).

### Tests-last is acceptable

`host/` stdio registration and worker supervision wiring; thin read adapters that only marshal a LanguageService call into a result shape.

**Unified diff generation** is explicitly SKIP-with-justification: it is an algorithm with real boundary cases (hunk grouping, context lines, CRLF, missing trailing newline), so rather than writing and red-testing our own, the server depends on an established diff library and tests only its own invocation.

### Five layers

| # | Layer | Content |
|---|---|---|
| 1 | Unit, no compiler | Routing (both levels), cycle detection, splice, file-operation inversion, diagnostic delta, caps, hashing, undo, path validation. Fast and pure; the bulk of the red-first work. |
| 2 | Integration on synthetic fixtures | Two fixture repos mirroring real shapes: one flat (`strict: true`, root `include`), one solution-style (root `references` + `tsconfig.app` / `tsconfig.node`). |
| 3 | **Version matrix** | Core tools against **5.6.3, 5.9.3, 6.0.3** as separate fixture `node_modules`, plus the named-`SyntaxKind` resolution test. This is how decision 3 stops being a claim. Least glamorous infrastructure here and the piece most likely to be skipped — therefore explicit. |
| 4 | Read-only smoke on real repos | Plausible, non-empty results on known symbols in all four. Catches "works on fixtures, dies on 112k lines." |
| 5 | Apply round-trips in disposable worktrees | Every mutating tool against real repos in a throwaway worktree, discarded after. |

**Layer 5 needs a dependency graft.** In TradeWise, `frontend/node_modules`, `frontend/.next` and `next-env.d.ts` are all gitignored (verified with `git check-ignore`), so a fresh worktree has no resolvable `typescript` — and decision 3 refuses rather than falling back, so the layer would simply fail to load. It also lacks the `include` entries `.next/types/**/*.ts` and `next-env.d.ts`, giving a program that differs from the primary's.

Fixture step: **junction `node_modules` from the primary checkout into the worktree** before load, and record that the `.next`-derived inputs are absent so assertions do not depend on them. This reuses the pattern `bsweep-worktree.mjs` already implements as `dependencyGraft: junction | symlink`, rather than paying an `npm ci` per run.

### Structural tests

- No static `typescript` import outside the compiler adapter.
- No numeric `SyntaxKind` literal in `analysis/`.
- No module outside `*_apply` / `revert_*` imports `FileWriter`.
- `_apply` and `revert_*` are the only tools declaring `readOnly: false`.
- Injected-failure test: a `FileWriter` failing on the Nth file asserts full revert (text **and** file operations) and a reported failure.

## Build sequence (approach A — vertical spine first)

```
workspace_load -> compiler resolution -> worker spawn
              -> project resolution -> two-level routing
  find_references   (read; exercises TypeChecker via getProgram)
  goto_definition   (read; exercises routing)
  document_symbols  (read; cheapest sanity check)
  rename_preview / rename_apply
                    (write; exercises the whole apply contract)
```

Five tools, across all four repos and all three TS versions.

Rationale: the two unknowns most able to invalidate this design are **dynamic loading across 5.6–6.0** and **formatting-preserving apply**. Both are answered only by real code. The spine forces them into week one, before breadth exists to rewrite, and proves the preview/apply discipline before ~31 mutating tools depend on it.

Rejected alternatives:

| Approach | Why rejected |
|---|---|
| Horizontal layers (all reads, then all writes) | Defers every apply-safety question to the back half, where the risk lives; the catalog's shape sets around read-only assumptions first. |
| Port Roslyn's ~180-tool catalog | Inherits decisions made for a different compiler — Roslyn preserves trivia, TS does not; C# has no `tsconfig` topology; a third of the catalog has no TS analogue. Builds to a shape rather than to the gap. Naming conventions borrowed regardless. |
| tsserver as a child process | No `TypeChecker` over the protocol — see § Architecture. |

## Review record

Cold adversarial review (cycle 0) returned 1 block, 22 warn, 2 info; all accepted. Notable corrections:

| Finding | Change |
|---|---|
| Splice-only invariant contradicted `move_file` and caller-edit tools (**block**) | Narrowed invariant + explicit file-operation kind through preview/undo/path-bound |
| `prepareRename` does not exist in TS 5.6.3/5.9.3/6.0.3 | → `getRenameInfo`; `TsApi` members now sourced from `typescript.d.ts` |
| Separate `Program` doubles work and goes stale | Materialize `LanguageService` only; `getProgram()` for reads |
| No module owned the algorithms | Added `analysis/` |
| `SyntaxKind` numeric drift unaddressed | Named kinds only + structural and matrix tests |
| tsserver-as-child-process never considered | Rejected-alternative row with the concrete reason |
| In-process compiler crash kills all workspaces | Decision 6: worker per workspace |
| Layer-5 worktrees have no `node_modules` (gitignored) | Junction graft fixture step |
| Floor 5.0 unverified | Narrowed to 5.6 |
| `get_test_coverage_map` is a process runner, not analysis | Dropped with `test_impact_select` |
| `structural_search` duplicates ast-grep | Dropped |
| No `workspaceId` on any signature | Roslyn's rule adopted verbatim |
| `diagnosticsBefore` scope unstated | `affectedFiles` default + `verifyScope` opt-in + position-insensitive identity |
| MCP `readOnlyHint`/`destructiveHint` seam unused | Required on every tool + structural test; `TS_MCP_READONLY` also filters `tools/list` |
| 7 red-first components missing | All added; diff generation SKIP-with-justification |
| Tool count wrong (lifecycle excluded) | 72 = 41 + 31 |
| `workspace_info` vs Roslyn's `workspace_status` | Renamed |

One reviewer sub-claim was **not** accepted: it stated the metrics names "match neither Roslyn nor Jedi." Roslyn does expose `get_complexity_metrics`, `get_coupling_metrics` and `get_cohesion_metrics`; the names were aligned by adopting Roslyn's `get_` prefix rather than renaming to Jedi's `code_metrics`.

Reviewer also noted the cited surface-test skills resolve at `C:/Code-Repo/Roslyn-Backed-MCP/skills/`, not `~/.claude/skills/` — corrected in § Testing by dropping the path claim.

Both prior open items are closed: the TS floor is now 5.6 (matrix-backed), and `dbhub`'s re-clone requirement is recorded in § Target repos.

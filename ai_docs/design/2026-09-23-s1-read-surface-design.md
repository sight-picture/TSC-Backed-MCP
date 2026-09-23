# S1 — Agent-first read surface (design spec)

<!-- purpose: Design for catalog sub-project S1 (11 new read tools + shipped-tool migration), the first slice of the wider tool catalog. Extends, and where noted amends, 2026-09-21-tsc-mcp-design.md. -->
<!-- scope: in-repo -->

| Item | Value |
|---|---|
| Status | Hardened: cold adversarial review cycle 0 (0 block, 19 warn), all resolved (see Review record); pending operator review |
| Parent spec | `ai_docs/design/2026-09-21-tsc-mcp-design.md` (binding for everything not amended below) |
| Consumer | AI agents. Every decision below is justified by agent cost: `tools/list` tokens per session, result tokens, round-trips, first-call input correctness. Human ergonomics are not a criterion. |
| Baseline | 13 tools shipped (spine + `apply_with_verify` + `revert_*`), HEAD `6618b86` |

## Roadmap (catalog decomposition)

Remaining catalog at baseline = **59 tools** (33 read + 26 mutating) of the parent spec's 72. The earlier "36 + 26" figure came from a 5-tool spine snapshot and was wrong.

| Slice | Content | Status |
|---|---|---|
| **S1** | Read surface: navigation, diagnostics, syntax tree; migrate 4 shipped tools | **This spec** |
| S2 | `analysis/` module: metrics, hygiene, structure (`project_graph`, `module_dependencies`, `find_circular_imports`, `check_layer_violations`), `type_coverage`, test refs; also `semantic_grep` (deferred from S1) | Not started |
| S3 | LanguageService edit tools (`organize_imports`, `code_fix`, `fix_all`, `refactor`, `extract_*`, `add_import`, `remove_unused_imports`, `format_*`) via a generic edit builder | Not started |
| S4 | File operations (`move_file`) + caller-supplied edits (`text_edit`, `multi_file_edit`); changes `EditPreview`/`UndoRecord`/`EditStore`/`FileWriter` | Not started |
| S5 | LRU eviction (pin outstanding `editId`) + layer-5 worktree apply tests; backlog rows `lru-eviction-materialized-projects`, `layer5-worktree-apply-roundtrip` | Not started; deliberately outside S1 |

## Goal / non-goals

**Goal.** Give an agent compiler-accurate answers to navigation and diagnostic questions in the fewest tokens and calls, with inputs an LLM can produce correctly on the first attempt.

**Non-goals.** Roslyn tool-name parity beyond what earns its schema tokens. Tools that duplicate an agent's built-ins (Read, rg, ast-grep). Any mutating tool (S3/S4). Analysis algorithms (S2).

## Locked decisions

| # | Decision | Agent-cost rationale |
|---|---|---|
| D1 | **Routing by question type.** Usage-style tools search every project that *sees* the file (`projectsSeeing`); symbol-property tools use the owner only; `symbol_search` and `workspace_diagnostics` fan out over all projects. | A missed consumer silently yields a wrong refactor; fanning out property queries yields contradictory answers under differing compiler options. |
| D2 | **One position input form: `file` + `line` + `text` (+ optional `occurrence`).** Replaces `position` offsets on all position tools, including the 4 shipped ones (breaking; private repo). | LLMs read line-numbered source but miscount columns/offsets. One form = smallest `tools/list` schema and no either/or validation errors. |
| D3 | **Grouped results with source line.** Path stated once per group, workspace-relative; hits `{line, text, src}`. Default cap 100 with true `total`/`truncated`. | Hits chain directly into the next call and usually remove a follow-up Read; grouping removes per-hit path repetition. |
| D4 | **Trim overlapping tools** (parent spec amended, see below). | Each schema costs tokens every session; each overlap costs calls. |
| D5 | **Handler registry** in the worker; two open backlog rows are prerequisites (rationale in Build order). | Keeps files small enough for agents (and executors) to hold in context; new tools inherit correct error/fan-out behavior. |

## Agent-facing conventions (all tools)

### Position input

| Field | Type | Rule |
|---|---|---|
| `workspaceId` | string, optional | Omit only when exactly one workspace is loaded (unchanged). |
| `file` | string | Workspace-relative or absolute; resolved against `rootDir`, containment-checked. |
| `line` | int ≥ 1 | 1-based, as shown by Read/grep output. |
| `text` | string | Whole-token match on that line (tokenization below). |
| `occurrence` | int ≥ 1, default 1 | Which match when `text` repeats on the line. |

Whole-line tools (`enclosing_symbol`, `get_syntax_tree`) take `line` only (`text` optional).

**Tokenization (pins `text`/`occurrence`).** Addressable tokens are identifiers, keywords, and private names (`#x`). Punctuation and operators (`=>`, `.`) are not addressable. Text inside comments and string/template-literal contents is excluded from matching. A token is addressed by the line on which it *starts*; a multi-line token (template literal) is never addressable. Occurrences are counted left to right over addressable tokens only. Red-first (see Testing).

**Line numbering.** `LineIndex` (our own, `core/position.ts`) treats only `\n` and `\r\n` as line breaks, because agents get line numbers from Read/rg/grep, which count exactly those. TypeScript's own line map also breaks on lone `\r` and `U+2028` (verified on 5.9.3), which would misalign lines in files containing them, so it is deliberately not used for agent-facing line numbers. Character offsets remain UTF-16 code units, BOM excluded.

| Resolution outcome | Behavior |
|---|---|
| Match | Result echoes `at: {line, character}` (1-based, UTF-16 code units). When `text` matches more than once and `occurrence` was omitted: `occurrences: n`. |
| `text` absent from the line | Error `SymbolNotOnLine` + `hint` listing the tokens actually on that line (max 10). |
| `line` beyond file end | Error `LineOutOfRange` + `hint` with the file's line count. |

### Results

| Aspect | Rule |
|---|---|
| Envelope | `{results, total, omitted, truncated, projects, failed?}`. `projects` = projects consulted (usage tools); `failed` = `[{project, code}]`, present only when a project could not answer. |
| Partial results | If one project's program throws (e.g. broken tsconfig), the others still answer; the failure is reported in `failed`, never silently dropped. The tool errors outright only when *no* project could answer. |
| Grouping | `{ "<relative/path.ts>": [ {line, text, src}, … ] }`; paths `/`-separated. |
| External files | Outside `rootDir`: absolute path, group flagged `external: true` (unchanged semantics; answered, not refused). |
| `src` | Trimmed source line, ≤160 chars. |
| Caps | Composes the shipped `capList` (`core/caps.ts`), keeping `total`, `omitted`, `truncated`; the per-tool default becomes 100 (was `DEFAULT_CAP` 500) and `cap` raises it. `capList` stays; the parent spec's caps default is amended. Syntax tree: 300 nodes. |
| Dedup | Cross-project usage hits dedup on `file + start + length`; `total` is counted after dedup. `symbol_search` dedups on `file + start`. |
| Write hits | `w: true` present only on write-access hits. |

### Errors

`isError` result with a stable `code` and a one-line `hint` naming the fix. Codes cross the worker IPC as typed errors (`core/error-codes.ts`). New codes: `SymbolNotOnLine`, `LineOutOfRange`, `NotCallable`. Existing: `NoOwner`, `AmbiguousOwner`, `NotRenameable`, `PathEscape`, `UnsupportedEncoding`.

### `tools/list` budget

Structural test: each tool description ≤400 chars (the migration trims shipped descriptions that exceed it, e.g. `find_references`). Total serialized `tools/list` size: an interim per-tool byte budget applies during the build; the **ratchet is fixed at the measured size at the end of S1** and is only ever lowered afterward without operator sign-off.

## Tool contracts

Verified against TypeScript 5.9.3 on 2026-09-23 (bracketed); layer 3 re-verifies on 5.6.3 and 6.0.3.

| Tool | Compiler API | Routing | Result |
|---|---|---|---|
| `find_implementations` | `getImplementationAtPosition` [base member + overriding members; class → itself + all transitive subclasses; interface member → implementers] | sees | usage hits; the queried declaration itself is excluded. **Absorbs `find_overrides`.** |
| `find_references` (shipped) | `findReferences` [`isWriteAccess` per reference] | sees | usage hits. New `only?: 'writes' \| 'type-positions'`. **Absorbs `find_property_writes` and `find_type_usages`.** |
| `goto_type_definition` | `getTypeDefinitionAtPosition` | owner | definition hits |
| `type_hierarchy` | heritage-clause walk (supers) + `getImplementationAtPosition` (subs) | supers owner; subs sees | `{supers, subs}` each `{name, kind, file, line}`; `subs` transitive, queried type excluded; cycles guarded |
| `callers_callees` | `provideCallHierarchyIncomingCalls` / `OutgoingCalls` [both verified; `prepareCallHierarchy` returns `undefined` for a non-callable target] | callers sees; callees owner | grouped hits; `direction: 'callers' \| 'callees' \| 'both'`. Non-callable target → `NotCallable` + hint. |
| `symbol_search` | `getNavigateToItems` [verified] | all projects, dedup | `{name, kind, container, file, line}`; `kinds?` filter |
| `symbol_info` | `getQuickInfoAtPosition` + `getSignatureHelpItems` + `getDefinitionAtPosition` | owner | one object `{name, kind, type, signatures[], doc, declaredAt}`. **Absorbs `type_info` + `signature_help`.** |
| `enclosing_symbol` | navigation-tree span walk | owner | chain outermost→innermost `{name, kind, line, endLine}`. Without `text`: the chain at the line's first non-whitespace column; with `text`: the chain at that token. |
| `project_diagnostics` | `getSyntacticDiagnostics` + `getSemanticDiagnostics` per file | per owner | grouped `{line, character, code, category, message}`; `summary` counts by code; params `project?`, `files?`, `severity?`. **Absorbs `compile_check`.** |
| `workspace_diagnostics` | same, all projects | all | **summary only**: counts by code/category, per-file counts (top N); details via `project_diagnostics(files)` |
| `diagnostic_details` | `getCodeFixesAtPosition` | owner | input `file`, `line`, `code` (+ `text`): the server finds the diagnostic with that code on that line and uses its span, so the agent copies fields straight from a `project_diagnostics` hit. Result `{fixName, fixId, description}[]` + related info; the contract S3's `code_fix` consumes. |
| `get_syntax_tree` | parsed source file | owner | `{kind, line, endLine, children}`; `depth` (default 3), optional `line`/`endLine` region, 300-node cap |

**`find_references` filters.** `only:'writes'` reports TypeScript's `isWriteAccess` verbatim: verified that an initializer (`name = 'x'`) and an assignment are writes and a bare declaration (`bare: string;`) is not. `only:'type-positions'` is a closed list: type annotation (parameter, return, property, variable), heritage (`extends`/`implements`), type argument, `new` expression, `as`/`satisfies`. Anything else is excluded.

**`get_syntax_tree` kind names.** `ts.SyntaxKind[kind]` is wrong for aliased values (verified: `EqualsToken` → `"FirstAssignment"`, `BreakKeyword` → `"FirstKeyword"`). The adapter builds a per-instance reverse map that skips `First*`/`Last*` marker names and resolves each value to its canonical name; a layer-3 test asserts canonical names on all three TS versions.

`workspace_status` gains the health fields (worker liveness, pending request count, TS version), **absorbing `workspace_health`**. `get_source_text` is removed: the agent's Read covers source text, and `rename_preview` already carries diffs, so no snapshot/preview text needs a tool.

### Migration of shipped tools

| Tool | Change |
|---|---|
| `document_symbols` | Items `{name, kind, line, text}` (was `start`). |
| `find_references` | New position input, grouped output, `only` filter, description trimmed to ≤400. |
| `goto_definition` | New position input, grouped output. |
| `rename_preview` | New position input; file lists workspace-relative. Preview summary otherwise unchanged. |

`rename_apply`, `apply_with_verify`, `revert_*`, workspace lifecycle: unchanged.

## Parent-spec amendments (recorded in the parent doc when this spec lands)

| Parent item | Amendment |
|---|---|
| Tool catalog count (72) | Removed as separate tools: `get_source_text`, `compile_check`, `workspace_health`, `type_info`, `signature_help`, `find_overrides`, `find_property_writes`, `find_type_usages` (8 tools; capabilities preserved as noted above). `semantic_grep` is deferred to S2, not removed. Catalog total becomes 64; after S1 ships, 40 tools remain (S2–S4). |
| Position addressing (offsets, implicit) | All position tools use `line` + `text` (D2). |
| Result shapes and caps (implicit; default 500) | Grouped + `src`, default cap 100 (D3). |

## Internal architecture (not agent-visible)

| Unit | Responsibility |
|---|---|
| `worker/context.ts` | Extracted plumbing: `projects()`, `ownerOf`, `projectsSeeing`, `refreshProjects`, program source-text access. |
| `worker/handlers/{navigation,diagnostics,structure,edits}.ts` | Each exports `kind → handler`. `documentSymbols`, `findReferences`, `gotoDefinition` move to `navigation`; `renamePreview` moves to `edits` (S3 extends it). |
| `worker/handlers.ts` | Lifecycle kinds (`ping`, `info`, `invalidate`, `reload`, `projects`, `diagnostics`) + dispatch over the merged registry. |
| `core/position.ts` (pure) | `LineIndex` (offset ↔ line/character over `\n`/`\r\n`; BOM excluded; UTF-16) and `resolveToken(lineText, {text, occurrence})` per the tokenization rule. |
| `core/results.ts` (pure) | Group-by-file, relativize against `rootDir`, external flag, cross-project merge/dedup, `symbol_search` dedup/`kinds` filter, direction merge for `callers_callees`. Composes `capList`. The worker returns flat absolute hits with `src`; the host shapes. |
| `tools/<tool>.ts` | One descriptor per tool (existing convention); `workerKind` names the handler. |

Compiler additions to the `TsApi` manifest (`compiler/ts-api.ts`): `getImplementationAtPosition`, `findReferences`, `prepareCallHierarchy`, `provideCallHierarchyIncomingCalls`, `provideCallHierarchyOutgoingCalls`, `getNavigateToItems`, `getQuickInfoAtPosition`, `getSignatureHelpItems` (`getCodeFixesAtPosition` is already listed). Validated at load like the rest.

## Build order and prerequisites

| Step | Work |
|---|---|
| 0 | Record the current `tools/list` size (informational; the ratchet is set at the end of S1). |
| 1 | Handler-registry refactor (no behavior change): `documentSymbols`, `findReferences`, `gotoDefinition`, `renamePreview` move by name. |
| 2 | Prerequisite rows (below). |
| 3 | `core/position.ts` + `core/results.ts` (red-first), new error codes. |
| 4 | Migrate the 4 shipped tools; trim over-budget descriptions. |
| 5 | New tools by group: navigation → diagnostics → structure. |
| 6 | Guards, layer-3 contract table, layer-4 smoke; fix the `tools/list` ratchet at the measured size. |

**Prerequisites (only rows with a demonstrated S1 dependency):**

| Row | Why S1 cannot proceed without it |
|---|---|
| `broken-tsconfig-policy` | The `failed`/partial-result semantics of every fan-out tool need one attributed behavior for a config that stops parsing mid-session; today reads answer from a stale set while `find_references`/`rename_preview` throw a bare message. |
| `handlers-ad-hoc-error-class` | Every new handler under `worker/handlers/` must throw named errors so codes cross the IPC; otherwise 11 tools add more `Unknown`-coded failures. |

`tool-annotation-hints-incomplete` and `registry-error-codes` have no S1 dependency and stay independent backlog rows.

## Testing

| Layer | Content |
|---|---|
| Red-first (specified test-first) | `core/position.ts` (CRLF, lone `\r` and `U+2028` as non-breaks, BOM, tabs, surrogate pairs, whole-token vs substring, `occurrence`, comment/string exclusion, multi-line tokens); `core/results.ts` (grouping, relativization, external flag, cap/total/omitted, cross-project merge and dedup on file+start+length, `symbol_search` dedup and `kinds` filter, `callers_callees` direction merge); `type_hierarchy` (supers walk with cycles, generics, multiple `implements`, transitive subs, queried type excluded); the `find_references` `only` classifier (writes, and every `type-positions` case in the closed list); the `SyntaxKind` name map; `enclosing_symbol` span walk (multi-symbol lines, with/without `text`); diagnostics summary aggregation; the `projectsSeeing` routing rule as a pure function. |
| Tests-last | Thin marshaling adapters: `goto_type_definition`, `symbol_info` (combines three calls, no branching logic). |
| Fixtures | New `test/fixtures/oop/` (classes, interfaces, overrides, generics, call chain, property writes, a TSX file). Solution-style pair where a sibling project consumes a shared file, asserting the "sees" rule for every usage tool. A deliberately broken sibling tsconfig, asserting `failed` and partial results. |
| Layer 3 | One table-driven contract file (`tool → fixture call → expected shape`) run on 5.6.3, 5.9.3, 6.0.3, including outgoing call hierarchy and canonical `SyntaxKind` names. |
| Layer 4 | Three added smoke calls on the real repos (`symbol_search`, `project_diagnostics` summary, `find_implementations`). |
| Structural guards | Description ≤400 chars + end-of-S1 `tools/list` ratchet; every `workerKind` has exactly one handler and vice versa; no bare `throw new Error` under `worker/handlers/`. |

## Out of scope / deferred

S2–S5 (see Roadmap). `semantic_grep` moves to S2: it is regex search with a string/comment filter (close to rg, which agents already have), and a correct implementation needs AST range collection or a full scanner re-scan protocol, verified on all three TS versions, plus a wall-clock budget and a bounded `cap`.

## Review record

Cold adversarial review (cycle 0): 0 block, 19 warn, red-first gap on 5 components. All accepted except one resolution.

| Finding(s) | Resolution |
|---|---|
| 1, 2, 10 (`semantic_grep` scanner, overlap with rg, ReDoS/unbounded scan) | Deferred to S2. |
| 3 (ratchet ambiguity, over-budget shipped descriptions) | Ratchet fixed at end of S1; migration trims descriptions. |
| 4 (3 vs 4 kinds) | Kinds named; `renamePreview` → `handlers/edits.ts`. |
| 5 (`get_source_text`) | Removal justified (Read; diffs carried by `rename_preview`). |
| 6 (tokenizer undefined) | Tokenization rule pinned; red-first. |
| 7 (outgoing calls, non-callable target) | Verified on 5.9.3; `NotCallable`; matrix in layer 3. |
| 8 (`diagnostic_details` input) | `file`+`line`+`code`(+`text`). |
| 9 (fan-out failure, dedup) | `failed`, partial results, dedup on file+start+length. |
| 11 (`capList` overlap) | Composed; `omitted` kept; default amended. |
| 12 (own `LineIndex` vs compiler line map) | **Rejected the reviewer's resolution**: TS breaks on lone `\r`/`U+2028`, agent line numbers do not; reason recorded above. |
| 13 (prerequisites) | Reduced to two, each with a stated dependency. |
| 14 (`enclosing_symbol` multi-symbol lines) | Defined. |
| 15 (`only` semantics) | `isWriteAccess` verbatim (verified); closed `type-positions` list. |
| 16-19 + red-first gap | All five components reclassified red-first. |

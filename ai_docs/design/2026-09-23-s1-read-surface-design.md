# S1 — Agent-first read surface (design spec)

<!-- purpose: Design for catalog sub-project S1 (11 new read tools + shipped-tool migration), the first slice of the wider tool catalog. Extends, and where noted amends, 2026-09-21-tsc-mcp-design.md. -->
<!-- scope: in-repo -->

| Item | Value |
|---|---|
| Status | Implemented in PR #38 (S1 plan retired; history in git); where code differs from this text, code governs (this doc was reconciled to the reviewed code in plan Task 23) |
| Parent spec | `ai_docs/design/2026-09-21-tsc-mcp-design.md` (binding for everything not amended below) |
| Consumer | AI agents. Every decision below is justified by agent cost: `tools/list` tokens per session, result tokens, round-trips, first-call input correctness. Human ergonomics are not a criterion. |
| Baseline | 13 tools shipped (spine + `apply_with_verify` + `revert_*`), HEAD `6618b86` |

## Roadmap (catalog decomposition)

Remaining catalog at baseline = **59 tools** (33 read + 26 mutating) of the parent spec's 72. The earlier "36 + 26" figure came from a 5-tool spine snapshot and was wrong.

| Slice | Content | Status |
|---|---|---|
| **S1** | Read surface: navigation, diagnostics, syntax tree; migrate 4 shipped tools (24 tools total) | **Implemented** (this spec) |
| [S2](../plans/2026-12-16-s2-analysis-catalog.md) | `analysis/` module: metrics, hygiene, structure (`project_graph`, `module_dependencies`, `find_circular_imports`, `check_layer_violations`), `type_coverage`, test refs; also `semantic_grep` (deferred from S1) | Proposed plan; operator contracts unapproved |
| [S3](../plans/2026-12-16-s3-language-service-edits.md) | LanguageService edit tools (`organize_imports`, `code_fix`, `fix_all`, `refactor`, `extract_*`, `add_import`, `remove_unused_imports`, `format_*`) via a generic edit builder | Proposed plan; operator contracts unapproved |
| [S4](../plans/2026-12-16-s4-file-operations.md) | File operations (`move_file`) + caller-supplied edits (`text_edit`, `multi_file_edit`); changes `EditPreview`/`UndoRecord`/`EditStore`/`FileWriter` | Proposed plan; operator contracts unapproved |
| [S5](../plans/2026-12-16-s5-lifecycle-validation.md) | LRU eviction (pin outstanding `editId`) + layer-5 worktree apply tests; backlog rows `lru-eviction-materialized-projects`, `layer5-worktree-apply-roundtrip` | LRU and opt-in rename roundtrip implemented in source; future writers require their own layer-5 coverage; current tests unverified |

## Goal / non-goals

**Goal.** Give an agent compiler-accurate answers to navigation and diagnostic questions in the fewest tokens and calls, with inputs an LLM can produce correctly on the first attempt.

**Non-goals.** Roslyn tool-name parity beyond what earns its schema tokens. Tools that duplicate an agent's built-ins (Read, rg, ast-grep). Any mutating tool (S3/S4). Analysis algorithms (S2).

## Locked decisions

| # | Decision | Agent-cost rationale |
|---|---|---|
| D1 | **Routing by question type.** Usage-style tools search every project that *sees* the file (`projectsSeeing`); symbol-property tools use the owner only; `symbol_search` and `workspace_diagnostics` fan out over all projects. `project_diagnostics` checks each file once under its owner. One owner rule for every tool: a file listed by several projects is owned by the first in graph order (`core/ownership.ts` `ownerMap`). | A missed consumer silently yields a wrong refactor; fanning out property queries yields contradictory answers under differing compiler options. |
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

**Tokenization (pins `text`/`occurrence`).** Addressable tokens are identifiers, non-reserved keywords, and private names (`#x`). Reserved words (ECMAScript + strict-mode, `RESERVED_WORDS` in `core/position.ts`) are lexed but NOT addressable: `text` naming one is `SymbolNotOnLine` listing the line's identifiers, because the compiler would otherwise answer about the adjacent declaration (`export` → the exported function). `this`/`super` are exempt (they denote a value at their own position). TS contextual keywords (`type`, `async`, `of`, ...) and primitive type names stay addressable. Punctuation and operators (`=>`, `.`) are not addressable. Text inside comments and string/template-literal contents is excluded from matching. A token is addressed by the line on which it *starts*; a multi-line token (template literal) is never addressable. Occurrences are counted left to right over addressable tokens only. Red-first (see Testing).

**Line numbering.** `LineIndex` (our own, `core/position.ts`) treats only `\n` and `\r\n` as line breaks, because agents get line numbers from Read/rg/grep, which count exactly those. TypeScript's own line map also breaks on lone `\r` and `U+2028` (verified on 5.9.3), which would misalign lines in files containing them, so it is deliberately not used for agent-facing line numbers. Character offsets remain UTF-16 code units, BOM excluded.

| Resolution outcome | Behavior |
|---|---|
| Match | Result echoes `at: {line, character}` (1-based, UTF-16 code units). When `text` matches more than once and `occurrence` was omitted: `occurrences: n`. |
| `text` absent from the line | Error `SymbolNotOnLine` + `hint` listing the tokens actually on that line (max 10). |
| `line` beyond file end | Error `LineOutOfRange` + `hint` with the file's line count. |

### Results

| Aspect | Rule |
|---|---|
| Envelope | `{results, total, omitted, truncated, projects?, failed?, external?}`. `projects` = projects consulted (usage tools); `failed` = `[{project, code, message}]`, present only when a project could not answer. |
| Partial results | If one project's program throws (e.g. broken tsconfig), the others still answer; the failure is reported in `failed`, never silently dropped. The tool errors outright only when *no* project could answer. Holds whether the config breaks mid-session or is already broken at load: a non-root sibling that cannot be read at build is skipped and listed in `failed` (also by `workspace_load`), and rejoins once it parses; only a broken root fails the load. |
| Grouping | `{ "<relative/path.ts>": [ {line, text, src, occ?, kind?, w?}, … ] }`; paths `/`-separated. `occ` is present only when the token is the 2nd or later of its text on its line, so every hit re-addresses exactly; `kind` is the compiler's ScriptElementKind on definition/implementation hits. |
| External files | Outside `rootDir`: the group key is the absolute path and is also listed in the envelope's `external: string[]` (answered, not refused). |
| `src` | Trimmed source line, ≤160 chars. |
| Caps | Composes the shipped `capList` (`core/caps.ts`), keeping `total`, `omitted`, `truncated`; the per-tool default becomes 100 (was `DEFAULT_CAP` 500) and `cap` raises it, up to 500 (no paging). `capList` stays; the parent spec's caps default is amended. Syntax tree: 300 nodes. |
| Dedup | Cross-project usage hits dedup on `file + start + length`; `total` is counted after dedup. `symbol_search` dedups on `file + start`. |
| Write hits | `w: true` present only on write-access hits (TypeScript's `isWriteAccess`, see the `find_references` note below). |

### Errors

`isError` result with a stable `code` and a one-line `hint` naming the fix. Codes cross the worker IPC as typed errors (`core/error-codes.ts`). New codes: `SymbolNotOnLine`, `LineOutOfRange`, `NotCallable`, `NoSymbol`, `NoDiagnostic`, `InvalidArgument`, `InvalidTsconfig`. Existing: `NoOwner`, `NotRenameable`, `PathEscape`, `UnsupportedEncoding`. The full worker map is `core/error-codes.ts`; a failed project in a fan-out carries `code: InvalidTsconfig` in `failed`, and a request owned by the broken project throws it.

### `tools/list` budget

Structural test: each tool description ≤400 chars (the migration trimmed shipped descriptions that exceeded it, e.g. `find_references`). Total serialized `tools/list` size: `TOOLS_LIST_BYTES_CEILING = 23800` in `test/structural/read-surface.test.ts` (measured 23744 for the proxy serialization at the end of S1; headroom 56 bytes). Raising it is an operator decision; backlog row `tools-list-schema-dedup` lowers it.

## Tool contracts

Verified against TypeScript 5.9.3 on 2026-09-23 (bracketed); layer 3 re-verifies on 5.6.3 and 6.0.3.

| Tool | Compiler API | Routing | Result |
|---|---|---|---|
| `find_implementations` | `getImplementationAtPosition` [base member + overriding members; class → itself + all transitive subclasses; interface member → implementers] | sees | Usage hits. Keeps compiler-emitted declaration-name spans, including quoted and numeric members. Keeps computed names when the workspace compiler emits an implementing declaration-name span. Excludes the queried declaration and contextual expression hits. **Absorbs `find_overrides`.** |
| `find_references` (shipped) | `getReferencesAtPosition` [flat spans, `isWriteAccess` per reference; the grouped `findReferences` is not used] | sees | usage hits. New `only?: 'writes' \| 'type-positions'`. **Absorbs `find_property_writes` and `find_type_usages`.** |
| `goto_type_definition` | `getTypeDefinitionAtPosition` | owner | definition hits |
| `type_hierarchy` | heritage-clause walk (supers) + `getImplementationAtPosition` (subs) | supers owner; subs sees | Target: a class, interface or type alias symbol, a value with construct signatures (nullable ignored), or an anonymous class; anything else → `InvalidArgument` naming `find_implementations` (ADR 0006). `{supers, subs}` each `{name, kind, file, line}`: deliberately a flat `name` (no `text`/`src`) and a flat `subs` list, not the grouped usage envelope; `name` + `line` (+ `occ`) re-address the hit. Supers add `rel` (extends/implements) and `depth`. Supers: breadth-first, cycle-safe, shortest depth, nearest first; nameless class ancestors are traversed but not listed; heritage that does not resolve to a class/interface (mixins) is skipped. Subs: transitive; the queried type is excluded even when queried at a usage site; `subsTotal`/`subsOmitted`/`truncated` are always present. |
| `callers_callees` | `provideCallHierarchyIncomingCalls` / `OutgoingCalls` [both verified; `prepareCallHierarchy` returns `undefined` for a non-callable target] | callers sees; callees owner | `{callers?, callees?}`, each a grouped envelope; `direction: 'callers' \| 'callees' \| 'both'`. Hits carry the compiler's `kind`. Unnamed callers are kept: module-level code is an empty-span hit with `kind: 'module'` and `text: ''`; an anonymous default export has text `default`. Non-callable target → `NotCallable` + hint. |
| `symbol_search` | `getNavigateToItems` [verified] | all projects, dedup | `{results: [{name, kind, container, file, line}], total, omitted, truncated}`; `kinds?` filter (compiler ScriptElementKind strings; `[]` = no filter). Hits from all projects are ranked globally (exact, prefix, substring, camelCase; case-sensitive first within each rank) BEFORE dedup (file+start) and cap. Lowercase query chunks can match substrings at word starts or a capital in the declaration name. Chunks containing capitals can match inside words in exact case. `fetchLimited: true` (+ `truncated`, `total` a lower bound) when any project returns ≥1000 items. Declaration files excluded unless `includeDeclarations`. |
| `symbol_info` | `getQuickInfoAtPosition` + the type checker (`getTypeOfSymbolAtLocation` / `getDeclaredTypeOfSymbol`, `getSignaturesOfType`; `getSignatureHelpItems` only answers inside call parentheses) + `getDefinitionAtPosition` | owner | one object `{name, kind, type, signatures[], doc, declaredAt}`. Type-only symbols (interface, type alias, type parameter) report their DECLARED type; classes/values keep the value-side type. Constructor signatures render as `(): Base` (no `new` marker; `kind` disambiguates). At a use site bound by an import the answer is the imported symbol's (`symbolAt` resolves the alias; `name` stays the local name asked about; `kind` is the compiler's quick-info kind, `alias`); `type_hierarchy` resolves the same way. **Absorbs `type_info` + `signature_help`.** |
| `enclosing_symbol` | navigation-tree span walk | owner | chain outermost→innermost `{name, kind, line, endLine}`. Without `text`: the chain at the line's first non-whitespace column, except that leading `export`/`declare`/`const`/`let`/`var` are stepped over to the declared name (navigation-tree spans for variables start at the name); a multi-symbol line without `text` returns only the outermost declaration, so pass `text` to pick one. With `text`: the chain at that token. |
| `project_diagnostics` | `getSyntacticDiagnostics` + `getSemanticDiagnostics` per file | per owner | grouped `{line, character, code, severity, message}`; `summary` counts by code and severity (true counts even when capped); params `project?`, `files?` (non-empty), `severity?`, `cap?`. Each file is checked ONCE under its OWNER (the one rule, D1: first project in graph order that lists it), so every reported diagnostic is found again by `diagnostic_details`; `project` is ignored when `files` is given. Files no healthy project owns, files whose owner is broken (in every mode, including the default), and files with no program source are listed in `unchecked`, never reported clean. **Absorbs `compile_check`.** |
| `workspace_diagnostics` | same, all projects | all | **summary only**: counts by code/severity, `topFiles`, `filesChecked`, `filesWithDiagnostics`, `projects`, optional `unchecked` count; details via `project_diagnostics(files)` |
| `diagnostic_details` | `getCodeFixesAtPosition` | owner | input `file`, `line`, `code` (+ `text`): the server finds the diagnostic with that code on that line and uses its span, so the agent copies fields straight from a `project_diagnostics` hit. `code` is the number as reported. Several same-code diagnostics on the line answer the leftmost with `matches` = count; `text` with no exactly matching span → `NoDiagnostic`; a line past the file end → `LineOutOfRange`. Result `{diagnostic, fixes: {fixName, fixId, description}[]}` + `related` (capped at 5, `relatedOmitted`); the contract S3's `code_fix` consumes. |
| `get_syntax_tree` | parsed source file | owner | `{tree, nodes, truncated?}`; a node is `{kind, line, endLine, text? (identifiers), more?, children?}`; `depth` (default 3, max 20), optional `line`/`endLine` region (`endLine` without `line` is `InvalidArgument`), `cap` (default 300, max 1000). The root SourceFile is always emitted (a blank or comment-only region yields `nodes: 1`); `more` counts in-region children omitted by depth or cap. |

**`find_references` filters.** `only:'writes'` reports TypeScript's `isWriteAccess` verbatim (`w: true` marks each): an initializer (`name = 'x'`) and an assignment are writes and a bare declaration (`bare: string;`) is not, but class/variable declarations, import/export specifiers and parameters DO count. Totals are post-filter. `only:'type-positions'` is a closed list: type annotation (parameter, return, property, variable), heritage (`extends`/`implements`), type argument, `new` expression, `as`/`satisfies`. Anything else is excluded: an instantiation expression (`Base<string>` outside a heritage clause) is not a type position, and a mixin `extends Mixin(Base)` is excluded.

**`get_syntax_tree` kind names.** `ts.SyntaxKind[kind]` is wrong for aliased values (verified: `EqualsToken` → `"FirstAssignment"`, `BreakKeyword` → `"FirstKeyword"`). The adapter builds a per-instance reverse map that skips `First*`/`Last*` marker names and resolves each value to its canonical name; a layer-3 test asserts canonical names on all three TS versions.

`workspace_status` gains the health fields (worker liveness, pending request count, TS version and where it resolved from; failing projects in `failed`), **absorbing `workspace_health`**, which was never built as a separate tool. `get_source_text` is removed: the agent's Read covers source text, and `rename_preview` already carries diffs, so no snapshot/preview text needs a tool.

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
| `worker/handlers/{navigation,symbols,hierarchy,diagnostics,structure,edits}.ts` | Each exports `kind → handler`. `navigation`: `documentSymbols`, `findReferences`, `gotoDefinition`, `gotoTypeDefinition`, `findImplementations`; `symbols`: `symbolInfo`, `enclosingSymbol`, `symbolSearch`; `hierarchy`: `typeHierarchy`, `callersCallees`; `diagnostics`: `projectDiagnostics`, `workspaceDiagnostics`, `diagnosticDetails`; `structure`: `syntaxTree`; `edits`: `renamePreview` (S3 extends it). |
| `worker/handlers/queries.ts` | `usageQuery` (fan out over projects that see the file) and `ownerQuery` (owner only): the two bodies every navigation handler is built from. |
| `worker/handlers.ts` | Lifecycle kinds (`ping`, `info`, `scriptVersion`, `invalidate`, `reload`, `projects`, `diagnostics`; plus the test-only `boom`, `crash`) + dispatch over the merged registry; a duplicate kind across groups throws at load. |
| `core/position.ts` (pure) | `LineIndex` (offset ↔ line/character over `\n`/`\r\n`; BOM excluded; UTF-16) and `resolveToken(lineText, {text, occurrence})` per the tokenization rule. |
| `core/results.ts` (pure) | Group-by-file, relativize against `rootDir`, external flag, cross-project merge/dedup, `symbol_search` dedup/`kinds` filter, direction merge for `callers_callees`. Composes `capList`. The worker returns flat absolute hits with `src`; the host shapes. |
| `tools/<tool>.ts` | One descriptor per tool (existing convention); `workerKind` names the handler. `Runtime.query` (`host/runtime.ts`) resolves a workspace-relative `file` (absolute still accepted) and returns the raw answer for `tools/shape.ts`. |

The worker keeps the offset form (`position`) internally for raw worker callers; only the tool layer is line+text.

Compiler additions to the `TsApi` manifest (`compiler/ts-api.ts`): `getImplementationAtPosition`, `prepareCallHierarchy`, `provideCallHierarchyIncomingCalls`, `provideCallHierarchyOutgoingCalls`, `getNavigateToItems`, `getQuickInfoAtPosition` (`getReferencesAtPosition`, `getTypeDefinitionAtPosition` and `getCodeFixesAtPosition` are already listed; `findReferences` and `getSignatureHelpItems` are not used). Validated at load like the rest.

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

**Prerequisites (only rows with a demonstrated S1 dependency; both closed in Tasks 2-3 of the S1 plan):**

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
| Layer 3 | `test/tool-contracts.ts` (the `tool → fixture call → expected shape` table) run by `test/matrix/read-surface.test.ts` on 5.6.3, 5.9.3, 6.0.3, including outgoing call hierarchy and canonical `SyntaxKind` names; a coverage guard fails when a table-driven tool in `SPINE_TOOLS` has no row. |
| Layer 4 | Three added smoke calls on the real repos (`symbol_search`, `project_diagnostics` summary, `find_implementations`); the last two are vacuous on clean repos (row `smoke-non-vacuous`). |
| Structural guards | `test/structural/read-surface.test.ts`: description ≤400 chars; `tools/list` ≤ `TOOLS_LIST_BYTES_CEILING`; every `workerKind` has exactly one handler and vice versa; no bare `throw new Error` under `worker/handlers/` (row `request-path-bare-throws` widens it). |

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

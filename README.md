# tsc-backed-mcp

An MCP server that answers TypeScript questions — symbols, references, definitions — and performs safe refactors, using the TypeScript compiler **your project already has installed**. It never bundles its own compiler, so its answers match what `tsc` says in your repo, on the TypeScript version your repo actually uses.

The server offers 57 tools for workspace loading, compiler-backed reads (navigation, hierarchy, diagnostics, syntax trees, dependency graphs, class cohesion, callable complexity, module coupling, unused imports, unused symbols, duplicate code, type coverage and static test references), and preview → apply → undo for rename, diagnostic fixes, adding imports, refactoring, extraction, formatting and import cleanup that refuses to touch files that changed underneath it.

## What it does

| Tool | What you get |
|---|---|
| `server_info` | Server name, version, stdio transport, and supported workspace TypeScript range (`supportedTypeScriptRange`) |
| `workspace_load` | Load a project from the absolute path of its root `tsconfig.json` (solution-style roots expand into their referenced projects) |
| `workspace_list`, `workspace_status`, `workspace_close` | What is loaded, worker health, the TypeScript each workspace resolved to, projects that failed to parse; unload |
| `document_symbols` | Top-level declarations of a file as `{name, kind, line, text}`; imports are counted in `importsOmitted` |
| `find_references`, `find_implementations` | Compiler-accurate references (`only`: writes or type usages) and implementations, searched across every project that sees the file, grouped by file |
| `goto_definition`, `goto_type_definition`, `symbol_info` | Where a symbol or its type is declared, and one-call "what is this" (kind, type, signatures, docs) |
| `type_hierarchy`, `callers_callees`, `enclosing_symbol` | Ancestors/descendants, callers/callees, and which declaration a line is in |
| `symbol_search` | Declarations by name across all projects, compiler-ranked |
| `project_diagnostics`, `workspace_diagnostics`, `diagnostic_details` | Errors per file with counts, a workspace summary, and the code fixes for a diagnostic |
| `project_graph` | Direct references and first-owner file counts for every loaded config, including empty solution roots and broken or missing references |
| `module_dependencies` | Outgoing imports, re-exports and require calls by source and project, with type-only edges, unresolved literals, computed expressions and incomplete coverage flagged |
| `find_circular_imports` | Cyclic groups per project, including self-imports. Select any member to get the whole group. Set `includeTypeOnly` to include type-only edges. |
| `check_layer_violations` | Imports from lower to higher layers, including type-only sites. Reports unmatched patterns and incomplete coverage. |
| `get_cohesion_metrics` | Fraction of instance-method pairs sharing a field, with pair counts per class. |
| `get_complexity_metrics` | Cyclomatic complexity and branch counts per callable, including nested functions and callbacks. |
| `get_coupling_metrics` | Distinct importers, imports, instability and external dependencies per module and project. |
| `find_duplicated_code` | Repeated compiler token runs and their source ranges across the workspace. |
| `test_reference_map`, `test_related_files` | Direct references and import-only sites grouped by test or production file, with test-side locations. |
| `type_coverage` | Fraction of declaration sites without top-level `any`, with explicit and inferred locations. |
| `find_unused_imports` | Unused local import bindings, grouped by whether the declaration is wholly or partially unused. |
| `find_unused_symbols` | Compiler-reported unused locals and export candidates unreachable from explicit and package entries. |
| `get_syntax_tree` | Bounded syntax tree of a file or line region with canonical kind names |
| `rename_preview` | Compute a rename without writing. Returns an `editId` and a bounded summary (true totals, capped file list and diff); the full edit stays staged in the server (25 most recent previews per workspace) |
| `rename_apply` | Apply exactly what was previewed, or refuse if a guarded file changed. Returns a `diagnosticsDelta`: errors the rename added or removed, each file checked by its owning project |
| `format_document_preview`, `format_document_apply` | Preview and apply TypeScript formatting for one file |
| `format_range_preview`, `format_range_apply` | Format only a selected range, refusing edits that cross its boundaries |
| `refactor_preview`, `refactor_apply` | Discover compiler refactors at a token or range, then choose and apply one action |
| `extract_method_preview`, `extract_method_apply` | Extract a selection to a function or method in the chosen scope |
| `extract_variable_preview`, `extract_variable_apply` | Extract an expression to a constant in the chosen scope |
| `add_import_preview`, `add_import_apply` | Choose a compiler-suggested import for an unresolved name, preview it and apply it |
| `code_fix_preview`, `code_fix_apply` | Discover or preview a single TypeScript fix for a diagnostic, then apply the selected edits |
| `fix_all_preview`, `fix_all_apply` | Preview and apply a TypeScript fix across one file |
| `organize_imports_preview`, `organize_imports_apply` | Preview and apply compiler import cleanup for one owned file: remove unused bindings and sort/combine imports and re-exports |
| `remove_unused_imports_preview`, `remove_unused_imports_apply` | Preview and apply compiler unused-import removal for one owned file, preserving surviving import order |
| `apply_with_verify` | Apply any previewed edit, then verify: a new compiler diagnostic auto-reverts the edit and reports a no-op |
| `revert_last_apply`, `revert_apply_by_sequence` | Undo an apply, refusing if a file has changed since it |

Positions are `file` + `line` + `text` (the identifier on that line), not a character offset; every hit carries the line and text to chain into the next call. `type_hierarchy` is the exception in shape: `supers` and `subs` are flat lists whose `name` is that text, and `subsTotal`, `subsOmitted` and `truncated` are always present. It answers for a class, interface, type alias or constructible value and refuses other targets; use `find_implementations` for members.

## Trace direct test references

Call `test_reference_map` with `{"files":["src/cart.test.ts"]}` to see what that test references. Call `test_related_files` with `{"files":["src/cart.ts"]}` to find tests that reference that production file. Omit `files` for all groups. Both tools report the same occurrences at the test site. For example, an import of `total as sum` followed by `sum(items)` reports `symbol: "total"` and `text: "sum"`. Each hit includes the other file, project, zero-based UTF-16 start and length, one-based line and character, and a source excerpt.

Tests default to case-sensitive `*.test.*`, `*.spec.*` and files under an exact `__tests__` directory, including hidden files and parent directories. Replace these defaults with a nonempty `testGlobs` list such as `["spec/**/*.ts", "src/check?.js"]`. Match workspace-relative compiler paths using literal components, `*`, `?` and whole-component `**`. Use explicit prefixes such as `.hidden/**/*.test.*` or `../../test/*.test.ts` for hidden or parent directories. Absolute paths, negation, braces, classes, parentheses and partial globstars are invalid.

Direct reads and writes, type uses, property keys, destructuring, JSX and attached JS documentation count. A pair with no such use gets one `import-only` hit per direct module site, with the quoted specifier and a null symbol. A barrel can have an import-only site alongside a reference to the defining file. Named defaults use the declaration name and anonymous defaults use `default`. A computed unique-symbol member uses its written declaration name, such as `[k]`, and an imported key may contribute a separate hit at the same position. Test-to-test links, re-exports and transitive calls are excluded.

The tools inspect each healthy project that sees a file. Select `project` before deduplication to replay one project's evidence. The first contributing project supplies a shared fact. Both directions prioritize in-root tests and cap individual occurrences at 100 by default, 500 maximum. Check `total`, `omitted`, `failed` and `incompleteProjects` for the extent of the answer. These are static references and do not establish runtime coverage.

## Find duplicate code

Call `find_duplicated_code` with `{"files":["src/use.ts"],"minTokens":20}` to find copies of runs in that file, including partners in other projects. The default minimum is 50 tokens. Choose an integer from 20 to 500. With both `project` and `files`, at least one occurrence must satisfy both filters.

The tool groups all starts of a run, including overlaps, when the entire group cannot extend one token farther in either direction. A shorter run can have more occurrences than a longer run containing it. The tool ignores comments and whitespace between tokens. It compares compiler kinds, identifiers and literal values, including exact bigint values and JSX and regex text. Tagged templates also compare raw text with physical line endings normalized to LF. For recovered tokens without a value it uses the original spelling.

A physical file contributes once. The spelling matching your filters takes priority, then the first eligible owner in graph order. That spelling determines how the compiler parses the file. To revisit a range, pass its `project` and `source` in `files` on the same graph. Read `length` UTF-16 units from zero-based `start` in the BOM-stripped file. `line` and `character` are one-based.

The default cap is 100 groups and the maximum is 500. Each retained group includes at least two occurrences, one matching your filters. Groups share up to 500 extra ranges. Check `omitted` for skipped groups, `omittedOccurrences` for missing ranges and `failed` for incomplete project coverage.

## Measure type coverage

Call `type_coverage` with `{"files":["src/use.ts"],"cap":10}` or omit filters for the workspace. In `const x: any = 1, y = x, z: any[] = []` the three variables give `explicitAny: 1`, `inferredAny: 1` and coverage of one third. Only top-level `any` counts, including the compiler's recovery type for unresolved names. Direct annotations that resolve to `any`, including aliases and applicable JavaScript JSDoc, count as explicit. Unannotated sites such as `const value = source as any` count as inferred.

The denominator includes named variables, parameters, properties and each callable return, including overloads and anonymous functions. Destructuring counts the bound names. Constructors, construct signatures, setters and index signatures contribute parameters only. The first owner supplies each source's types. The cap limits locations only. Coverage is null for zero sites. Check `incomplete` for failed projects.

## Find unused imports

Call `find_unused_imports` with `{"files":["src/use.ts"]}` or omit filters to scan the workspace. Each row locates a local binding by name and span. For `import { run, stop } from './jobs'` with only `run` referenced, the tool reports `stop` with `usage: "partial"`. If neither is referenced, both rows have `usage: "whole"`.

Type references, local re-exports and JSX factories count as uses. JavaScript files also include JSDoc `@import` bindings and attached JSDoc type references. Bare and empty imports have no bindings to report. A whole declaration can still load a module with side effects.

## Fix a diagnostic

Pass a diagnostic’s exact start to `code_fix_preview`, for example `{"file":"src/use.ts","line":2,"character":18,"code":2552}`. Count lines and UTF-16 characters from 1, excluding the BOM. Optional `text` must match the diagnostic span exactly. The response lists up to 100 fixes by default (maximum 500), with totals and any `unsupportedReason`. You can also get fixes and the start position from `diagnostic_details`.

Repeat the preview request with both `fixName` and `actionId` from one candidate. If the diagnostic, source or edit targets changed, discover fixes again. Review the diff for every affected file, then pass `workspaceId` and `editId` to `code_fix_apply` or `apply_with_verify`. Actions requiring commands or file creation cannot be staged.

To fix all occurrences in that file, choose a candidate with a `fixId`. Pass the same diagnostic location, `fixName` and `actionId` to `fix_all_preview`. The server looks up the compiler’s `fixId` itself and refuses ambiguous or cross-file fixes. Review the combined diff, then pass `workspaceId` and `editId` to `fix_all_apply` or `apply_with_verify`.

## Add a missing import

For an unresolved name, call `add_import_preview` with the exact diagnostic start, for example `{"file":"src/use.ts","line":2,"character":23,"code":2304,"text":"Hello"}`. Inspect `fixes` for the module specifier, exported and local names, import form and type-only flag. A default export has `importedName: "default"`. A namespace uses `"*"`. A candidate with `unsupportedReason` cannot be staged.

Repeat the request with the chosen `actionId`, even for one candidate. Use the ID from this tool’s discovery. Review the diff, then send `workspaceId` and `editId` to `add_import_apply` or `apply_with_verify`. If the source or candidates change, discover again. To undo, call `revert_apply_by_sequence` with the workspace and returned sequence.

## Choose a refactor or extraction scope

Use `refactor_preview` with a token such as `{"file":"src/use.ts","line":1,"text":"calculate"}` or with a range. For `extract_method_preview` and `extract_variable_preview`, supply a nonempty range in a file listed by the workspace tsconfig or a referenced project.

```json
{"file":"src/use.ts","range":{"start":{"line":2,"character":12},"end":{"line":2,"character":17}}}
```

Count lines and UTF-16 characters from 1, excluding the BOM. The end is exclusive. Inspect `actions` for the compiler's description of each scope and any `unsupportedReason`. Discovery lists up to 100 actions by default (maximum 500). Interactive actions and actions requiring commands or new files are unavailable.

Repeat the same request with one `actionId`, even for a single choice. Review the diff and pass `workspaceId` and `editId` to the matching apply tool or `apply_with_verify`. A suggested `renameLocation` points into the edited text. Renaming is a separate operation.

## Format a file or selection

Call `format_document_preview` with `{"file":"src/use.ts"}` for a whole file. To format lines 2 through 4 with two-space indentation, call `format_range_preview` with

```json
{"file":"src/use.ts","range":{"start":{"line":2,"character":1},"end":{"line":5,"character":1}},"indentSize":2}
```

Use a nonempty range with 1-based lines and UTF-16 characters excluding the BOM. The end is exclusive. If TypeScript expands the edit beyond the selection, preview refuses the whole edit. Try selecting complete lines.

Both previews accept `indentSize` and `tabSize` (integers from 1 to 16, default 4), `convertTabsToSpaces` (default true) and `newLineCharacter` (`"\n"` or `"\r\n"`, defaulting to the file’s style). The newline option controls inserted line breaks. Review the summary and pass `workspaceId` and `editId` to the matching apply tool or `apply_with_verify`.

## Clean up imports

Call `organize_imports_preview` with `{"file":"src/use.ts"}` to let your workspace compiler remove unused imports and sort/combine imports and re-exports. Use `remove_unused_imports_preview` to remove unused bindings while preserving the surviving import order. Both select one file listed by a tsconfig, inside the loaded workspace root. The first project listing the file owns the operation. A broken owner refuses the request even if another project can see the file.

Preview returns the same bounded summary as rename: `cap` defaults to 50 files and `diffLimit` to 20,000 UTF-16 characters. Inspect the diff, then pass explicit `workspaceId` and `editId` to the matching apply tool or to `apply_with_verify`. A different paired apply refuses before consuming the ID. All operations share the 25-preview limit, hash guards, diagnostics policy and undo history. A no-effect cleanup refuses without staging.

The compiler may rewrite import or re-export syntax; bytes outside its edit spans stay unchanged. These tools do not run a general formatter.

## Find unused symbols

Call `find_unused_symbols` with `{"entryPoints":["src/index.ts"],"files":["src/helpers.ts"]}`. The tool follows calls, references, types and re-exports across the workspace. It treats exports of `src/index.ts` as public and adds declared package entries. A package `bin` starts execution only. Include any other application or library entry points that consumers use.

Rows with `evidence: "local"` report compiler diagnostics and their codes, including suggestions when unused checks are disabled. Imports are excluded. Rows with `evidence: "export"` name declarations that the static scan could not reach. Dynamic access, reflection and external callers can still use them. Inspect `roots`, `coverage` and `failed` before acting. If `incomplete` is true, treat every export candidate as provisional. With no usable entries the tool reports `no-roots`.

Use `project` and `files` to filter the results after analysis. To revisit a row, pass its `project` and `source` in `files` with the same entry points, package manifests and compiler options. The default limit is 100 rows and the maximum is 500. Roots and coverage remain available at any limit.

## Measure module coupling

Call `get_coupling_metrics` with `{"project":"tsconfig.json","files":["src/use.ts"]}`. If two modules import `use.ts` and it imports one internal module twice, its row has `ca: 2`, `ce: 1` and `instability` equal to 1/3. Each neighbor counts once per direction, including type-only imports. A self-import counts in both directions. An isolated module has null instability.

Each project scores its own modules before applying filters or the row cap (100 by default, 500 maximum). The same file can have different scores across projects. `externalDependencies` lists distinct resolved library paths outside the project's module set. A path in that list can be inside the workspace. Only physically outside paths appear in `external`.

A row's `incomplete` flag means its project has unknown relationships, such as unresolved imports, computed targets or ambiguous aliases. Check `incompleteProjects` and `failed` for gaps across the workspace, including projects outside your filters.

## Measure class cohesion

Call `get_cohesion_metrics` with `{"project":"tsconfig.json","files":["src/use.ts"]}` or omit both filters to scan the workspace. If three methods read or write fields and only two share a field, the class has `numerator: 1`, `denominator: 3` and a score of 1/3. A pair counts once even when it shares several fields. Fewer than two methods yields a null score.

The compiler resolves fields by symbol, including private fields, inherited fields and constructor parameter properties. Only instance methods implemented in the class count. Constructors, accessors, static methods and inherited methods are excluded. Reads and writes in parameter defaults and arrow functions count. Calls to other methods add no indirect field uses.

## Measure callable complexity

Call `get_complexity_metrics` with `{"files":["src/use.ts"]}` to see each implementation's score and branch counts. Each callable starts at 1. Each if, loop, non-default case, catch, ternary, `&&`, `||` and `??` adds 1. Nested callables have separate scores. Parameter defaults count toward their callable.

For both class cohesion and callable complexity, the first project listing a file owns it. For an import-only file, the first healthy project containing it supplies the score. Optional `project` and `files` filters intersect. File selection prefers an exact compiler path across eligible projects, then a unique physical alias. Results default to 100 rows with a maximum of 500. Failed projects mark coverage incomplete. Each returned score covers the entire class or callable.

## Check import directions

Call `check_layer_violations` with `{"layers":[["src.app"],["domain"]],"files":["src/domain/model.ts"]}`. The layers run from highest to lowest. An import from `src/domain/model.ts` to `src/app/api.ts` violates the rule. The reverse direction is allowed.

A plain name matches a whole path component. A dotted name matches a workspace-relative module name or its prefix at a dot boundary. For example, `src.app` matches `src/app/api.ts` but misses `src/apps/api.ts`. The first match assigns the layer. A pattern cannot appear in two layers.

`files` limits outgoing sites. `unmatchedLayerPatterns` checks every module in the selected projects, including targets outside those files. Treat this list as provisional when `incomplete` is true. To revisit a violation, pass its `project` and put its `source` in `files`. Keep the layers the same.

## Cancel a request

Send `notifications/cancelled` with the active request ID. The SDK suppresses the reply. Project and workspace diagnostics and the diagnostic pass inside previews stop at the next between-file checkpoint after the worker receives cancellation. A synchronous compiler call can still finish, so there is no fixed time limit. A preview already staged stays staged.

Accepted workspace loads, closes, applies and reverts finish, including verification and rollback. Closing the connection drains accepted work. The current SDK ignores cancellation for numeric ID `0` and the empty string.

## Safety properties

- **Exactly what you previewed.** Applying never recomputes the edit. Each affected file is guarded by a hash taken at preview time; if any differs at apply time, nothing is written and the drifted files are named.
- **No half-edited trees.** If a write fails partway, every file is restored and the call reports a failure, not a partial success.
- **Undo does not clobber.** A revert refuses if a file has changed since the apply it would undo.
- **Read-only mode.** With `TS_MCP_READONLY=1` the writing tools are not even listed, and any attempt to write is refused before a file is touched.
- **One worker per workspace.** A compiler crash or out-of-memory in one workspace cannot take down the server or other workspaces; call `workspace_load` again to reload a crashed one.

## TypeScript compatibility

**Current support** uses each workspace's own TypeScript in the range `>=5.6.0 <7.0.0`. The test matrix covers 5.6.3, 5.9.3 and 6.0.3. TypeScript 7 workspaces are refused because the native compiler lacks the JavaScript LanguageService API this server uses. A version outside the range fails `workspace_load` with the `TsUnsupportedVersion` error code; use `tsc --noEmit` and text search for that project.

**Planned TypeScript 7 support** will use the workspace's own `tsc --lsp` through a second backend. The available tools may differ between backends.

## Install and run

Developed and tested on Node 24; the compiled output targets ES2023.

```bash
npm install
npm run build
node dist/host/cli.js   # speaks MCP over stdio
```

Register it with an MCP client:

```json
{
  "mcpServers": {
    "typescript": {
      "type": "stdio",
      "command": "node",
      "args": ["D:/TSC-Backed-MCP/dist/host/cli.js"],
      "env": { "TS_MCP_READONLY": "0" }
    }
  }
}
```

Then ask the client to call `workspace_load` with the absolute path of a `tsconfig.json`. The project you load must have `typescript` installed (`npm install` in that project).

## Limits of this first cut

- Symbol-property tools (`goto_definition`, `goto_type_definition`, `symbol_info`, `enclosing_symbol`, `get_syntax_tree`) and a rename's renameability check are answered by the single project that owns the file; usage-style tools (references, implementations, callers, subtypes) cross every project that sees it.
- A project's file list is re-read from its tsconfig before project-wide requests, so new files are seen. All graph tools use the loaded reference topology. Repeat `workspace_load` with the same path to pick up reference changes. Repairing a broken, previously unhosted config also rebuilds the graph and incorporates current references.
- Keep the paths returned by all graph tools exactly as written. A junction can give the same file two addresses, such as `a.ts` and `../real/a.ts`. Both can be inside the workspace. A path on another drive may need an absolute address. Check `external` for paths outside the workspace.
- To revisit a `project_graph` row, pass its `project`. Add `files` to restrict the result to the first owners of configured roots. For `module_dependencies`, pass the site's `project` and put its source key in `files`. For `find_circular_imports`, pass the group's `project` and `files` together. For a coupling, cohesion, complexity or unused import row, pass its `project` and put its `source` in `files`. Keep the graph and options the same. If a sibling failed, a partial module, cycle, layer or coupling result can include files that sibling owns. Selecting them explicitly raises the owner's error.
- Undo history persists across a server restart and is capped (50 records / 20 MB of before+after text, oldest evicted first).
- No file operations (move, create, delete) yet.

## Supported package surface

The supported interfaces are the MCP tools, the stdio CLI, and documented configuration. Deep imports into implementation modules such as `host`, `compiler`, `core`, or `tools` are internal and are not stable supported library APIs. Shipped JavaScript and type declarations do not confer API support; package exports remain unrestricted. See [ADR 0003](docs/adr/0003-supported-package-surface.md) for the boundary and migration guidance.

## Development

```bash
npm run typecheck   # source and tests
npx vitest run      # builds dist/, installs the TypeScript matrix on first run, runs the default suite
npm run test:smoke  # read-only smoke against local real-world repositories (maintainer machine only)
```

The suite includes a real end-to-end run of the built server over stdio and a version matrix against real compilers; the separate smoke lane exercises the server against local real-world repositories. See `AGENTS.md` for the architecture map and contributor rules, `ai_docs/design/` for the design, and [Documentation](docs/README.md) for setup and architecture decisions.

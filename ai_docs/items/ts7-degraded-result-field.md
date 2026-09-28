# ts7-degraded-result-field — Carry backend degradation statements through the read-result shapers

**row:** `ts7-degraded-result-field` · **pri:** `High` · **size:** `M`

## Anchors

- `src/tools/shape.ts`
- `src/tools/enclosing-symbol.ts:19-26`
- `test/tool-shape.test.ts`

## Acceptance

- [ ] One optional result field, defined once as a shared type (for example `degraded: string[]`), lists what the backend could not supply for this call. Every shaper that returns a result in which `ts7-read-tools` states a TS 7 difference passes the field through when the raw result carries it, and omits it when the raw result does not. There are six:
  - `usageResult` (`src/tools/shape.ts:44-54`), for `find_references`, `find_implementations`, `goto_definition` and `goto_type_definition`;
  - `symbolsResult` (`:59-74`), for `document_symbols`;
  - `callsResult` (`:124-136`), for `callers_callees`;
  - `symbolSearchResult` (`:181-203`);
  - `diagnosticDetailsResult` (`:316-326`);
  - `enclosingSymbolResult`, new (next bullet).
- [ ] `enclosing_symbol` builds its result inline from fixed fields (`src/tools/enclosing-symbol.ts:20-25`: `chain`, `at`, `queriedFileExternal`). That construction moves into an `enclosingSymbolResult` shaper in `src/tools/shape.ts`, which also passes the field through, and the tool returns it. The output is otherwise unchanged.
- [ ] The LanguageService backend never sets the field, so its results are unchanged, and the existing `test/tool-shape.test.ts` assertions stay as they are.
- [ ] `RawDiagnosticDetails.fixes[].fixName` (`:310`) becomes optional. A backend that has no TypeScript fix name then omits it rather than inventing one. The LanguageService handler still always sets it (`src/worker/handlers/diagnostics.ts:149`).
- [ ] `test/tool-shape.test.ts` covers each of the six shapers twice, once passing the field through and once omitting it. It also covers a fix entry without `fixName`, and `enclosingSymbolResult`'s `queriedFileExternal` for a file outside the root.
- [ ] The field costs no `tools/list` bytes, because no tool declares its result in a schema (`src/host/server.ts:94-95`: no tool uses `outputSchema`). `test/structural/read-surface.test.ts` stays green with the ceiling unchanged.

## Evidence

- Fourth cold-review fix pass, 2026-09-28. `ts7-read-tools` states three TS 7 degradations in the result: the `symbol_search` `kinds` collapse, missing code-fix names in `diagnostic_details`, and missing write classification on plain `find_references`. `ts7-version-dispatch` pins the last one end to end. No row anchored the place where results are built.
- Each read tool returns its shaper's output (`src/tools/symbol-search.ts:23`, `src/tools/find-references.ts:28`), and each shaper copies a fixed list of fields. `usageResult` spreads `groupUsage` (`src/core/results.ts:100-128`: `results`, `total`, `omitted`, `truncated`, `projects`, `failed`, `external`), then adds `at`, `occurrences` and `queriedFileExternal`. `symbolSearchResult` and `diagnosticDetailsResult` work the same way. Any extra field a handler returns is dropped before the agent sees it.
- `RawDiagnosticDetails` types `fixName` as a required string (`src/tools/shape.ts:310`). The `diagnostic_details` description promises `{fixName, fixId?, description}` per fix (`src/tools/diagnostic-details.ts:10`). That description stays unedited because of the `tools/list` ceiling, so the TS 7 gap is stated in this field instead.
- Fifth cold review, 2026-09-28: the passthrough list covered three shapers, but `ts7-read-tools` also has to state the `kind` coarsening wherever a TS 7 `kind` comes from a `SymbolKind` that stands for several kinds (spike `:53`: `const`, `let` and `var` all arrive as 13 Variable). `document_symbols` returns through `symbolsResult` (`src/tools/document-symbols.ts:14`), `callers_callees` through `callsResult` (`src/tools/callers-callees.ts:23`), and `enclosing_symbol` through an inline object (`src/tools/enclosing-symbol.ts:20-25`). All three copy fixed fields, so the statement would have been dropped. `find_implementations`, `goto_definition` and `goto_type_definition` already return through `usageResult` (`src/tools/find-implementations.ts:14`, `src/tools/goto-definition.ts:14`, `src/tools/goto-type-definition.ts:14`). Moving the inline object into `shape.ts` lets `test/tool-shape.test.ts` test it like every other shaper. The row is now 2 production / 1 test files, effective M.

## Context

- Unblocked and backend-agnostic. `ts7-read-tools` depends on it. `ts7-version-dispatch` and `ts7-matrix-tree` assert the field on TS 7, and `ts7-unstable-gaps` removes the write-classification entry once it fills `w`. Decision row: `publish-ts7-strategy`.
- It is a separate row because `ts7-read-tools` already edits 4 production files, and a fifth would make that row effective L.
- `src/tools/shape.ts` also appears in the anchors of four Low rows: `apply-warning-absolute-paths`, `diagnostics-tool-followups`, `locate-relativizer-followups` and `type-hierarchy-followups`. Each edits a different concern in that file (writer warnings, related paths, the relativizer, hierarchy hits), so no ordering is needed.

## Notes

- 2026-09-28 (fifth cold review): the passthrough grew from three shapers to six, adding `symbolsResult`, `callsResult` and a new `enclosingSymbolResult` that replaces `enclosing_symbol`'s inline result. With `src/tools/enclosing-symbol.ts` anchored, the row is 2 production / 1 test files, size M. It is still separate from `ts7-read-tools`, which would otherwise reach 6 production files.

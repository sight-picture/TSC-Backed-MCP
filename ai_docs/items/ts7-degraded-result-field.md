# ts7-degraded-result-field — Carry backend degradation statements through the read-result shapers

**row:** `ts7-degraded-result-field` · **pri:** `High` · **size:** `S`

## Anchors

- `src/tools/shape.ts`
- `test/tool-shape.test.ts`

## Acceptance

- [ ] One optional result field, defined once as a shared type (for example `degraded: string[]`), lists what the backend could not supply for this call. `usageResult` (`find_references`, `src/tools/shape.ts:44-54`), `symbolSearchResult` (`:181-203`) and `diagnosticDetailsResult` (`:316-326`) pass it through when the raw result carries it, and omit it when the raw result does not.
- [ ] The LanguageService backend never sets the field, so its results are unchanged, and the existing `test/tool-shape.test.ts` assertions stay as they are.
- [ ] `RawDiagnosticDetails.fixes[].fixName` (`:310`) becomes optional. A backend that has no TypeScript fix name then omits it rather than inventing one. The LanguageService handler still always sets it (`src/worker/handlers/diagnostics.ts:149`).
- [ ] `test/tool-shape.test.ts` covers each of the three shapers twice, once passing the field through and once omitting it. It also covers a fix entry without `fixName`.
- [ ] The field costs no `tools/list` bytes, because no tool declares its result in a schema (`src/host/server.ts:94-95`: no tool uses `outputSchema`). `test/structural/read-surface.test.ts` stays green with the ceiling unchanged.

## Evidence

- Fourth cold-review fix pass, 2026-09-28. `ts7-read-tools` states three TS 7 degradations in the result: the `symbol_search` `kinds` collapse, missing code-fix names in `diagnostic_details`, and missing write classification on plain `find_references`. `ts7-version-dispatch` pins the last one end to end. No row anchored the place where results are built.
- Each read tool returns its shaper's output (`src/tools/symbol-search.ts:23`, `src/tools/find-references.ts:28`), and each shaper copies a fixed list of fields. `usageResult` spreads `groupUsage` (`src/core/results.ts:100-128`: `results`, `total`, `omitted`, `truncated`, `projects`, `failed`, `external`), then adds `at`, `occurrences` and `queriedFileExternal`. `symbolSearchResult` and `diagnosticDetailsResult` work the same way. Any extra field a handler returns is dropped before the agent sees it.
- `RawDiagnosticDetails` types `fixName` as a required string (`src/tools/shape.ts:310`). The `diagnostic_details` description promises `{fixName, fixId?, description}` per fix (`src/tools/diagnostic-details.ts:10`). That description stays unedited because of the `tools/list` ceiling, so the TS 7 gap is stated in this field instead.

## Context

- Unblocked and backend-agnostic. `ts7-read-tools` depends on it. `ts7-version-dispatch` and `ts7-matrix-tree` assert the field on TS 7, and `ts7-unstable-gaps` removes the write-classification entry once it fills `w`. Decision row: `publish-ts7-strategy`.
- It is a separate row because `ts7-read-tools` already edits 4 production files, and a fifth would make that row effective L.
- `src/tools/shape.ts` also appears in the anchors of four Low rows: `apply-warning-absolute-paths`, `diagnostics-tool-followups`, `locate-relativizer-followups` and `type-hierarchy-followups`. Each edits a different concern in that file (writer warnings, related paths, the relativizer, hierarchy hits), so no ordering is needed.

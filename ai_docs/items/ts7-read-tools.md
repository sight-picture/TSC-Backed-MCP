# ts7-read-tools — Serve the read tools from `tsc --lsp`

**row:** `ts7-read-tools` · **pri:** `High` · **size:** `M` · **deps:** `ts7-workspace-model`

## Anchors

- (new) `src/lsp/handlers/navigation.ts`
- (new) `src/lsp/handlers/symbols.ts`
- (new) `src/lsp/handlers/diagnostics.ts`
- `src/worker/handlers/navigation.ts:81-92`
- (new) `test/lsp-read-tools.test.ts`
- `test/navigation-tools.test.ts`

## Acceptance

- [ ] `find_references` ← `textDocument/references` (`includeDeclaration: true`).
- [ ] `find_implementations` ← `textDocument/implementation` plus the same `skipSelf` and declaration-name keep filters the LanguageService backend applies (`src/worker/handlers/navigation.ts:81-92`), shared between both backends rather than copied.
- [ ] `callers_callees` ← `prepareCallHierarchy` + `callHierarchy/incomingCalls` / `outgoingCalls`; an empty prepare maps to the existing `NotCallable` error. Outgoing calls get a test (the spike never exercised them).
- [ ] `symbol_search` ← `workspace/symbol`; the `kinds` filter maps from LSP `SymbolKind`, and the tool description states what degrades (no `const`/`let`/`var` split).
- [ ] `goto_definition`, `goto_type_definition`, `document_symbols`, `enclosing_symbol` ← `definition`, `typeDefinition`, `documentSymbol` (enclosing computed from ranges).
- [ ] `project_diagnostics`, `workspace_diagnostics`, `diagnostic_details` ← `textDocument/diagnostic`, one pull per file (`workspaceDiagnostics` is false); project ownership stays with the host graph.
- [ ] Positions map `{line: line-1, character: tokenStart - lineStart}` (`LineIndex` already counts UTF-16 units); files containing a lone `\r` get a line translation with a fixture test, since LSP breaks lines on it and `LineIndex` does not.
- [ ] A parity test runs the spike's probe positions (`test/fixtures/oop`, `test/fixtures/solution`) through both backends and asserts identical `file:line:col` multisets.

## Evidence

- Spike `ai_docs/design/2026-09-24-ts7-lsp-spike.md:46-54` (per-tool comparison: references, call hierarchy, workspace symbol and pull diagnostics identical at `file:line:col`; implementation a superset explained by the backend's filters) and `:67-81` (tool map).
- The spike described the implementation keep filter as identifier-text; at HEAD `f55f097` it is `isDeclarationName` (`navigation.ts:87-90`). Port the current filter.

## Context

- Depends on `ts7-workspace-model`. `ts7-unstable-gaps` extends the navigation handler created here. Decision row: `publish-ts7-strategy`.

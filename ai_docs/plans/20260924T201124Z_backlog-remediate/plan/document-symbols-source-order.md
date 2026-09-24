| Field | Content |
|---|---|
| Route | direct |
| Diagnosis | At HEAD `243a118` `src/worker/handlers/navigation.ts:28-46` iterates `tree.childItems` (the navigation tree's case-insensitive alphabetical order) and caps with `capList` (:48) without sorting, while the `document_symbols` description promises source order. Field test: TradeWise `core.ts` with `cap:6` omits the first declaration (line 33). Tests: `test/document-symbols.test.ts`. |
| Approach | Acceptance (verbatim): `documentSymbols` sorts symbols by `start` before `capList`, so the list is in source order and a capped list is the first N declarations of the file; test: a file whose declarations are not alphabetical (e.g. `b` then `a`) returns them in source order, including with `cap` smaller than the total. Implementation: `symbols.sort((x, y) => x.start - y.start)` after the loop, before `capList`. |
| Scope | Production 1 (`src/worker/handlers/navigation.ts`). Tests 1 (`test/document-symbols.test.ts`). Fixtures: build the test workspace in a per-test mkdtemp root (pattern: `test/navigation-tools.test.ts:120-131`); do NOT edit the shared `test/fixtures/oop` (10 test files depend on it). |
| Tool policy | edit-only |
| Estimated context cost | 12000 |
| Risks | Existing assertions that relied on alphabetical order must be updated; that order was the bug. Conflict edge with `find-implementations-non-identifier-names` (same file). |
| Validation | `npx vitest run test/document-symbols.test.ts`; `npx tsc --noEmit -p tsconfig.json`; fast gates `npx vitest run test/structural test/registration.test.ts`; full `npm run typecheck && npm test` (ci_equivalent, at landing). |
| Performance review | N/A — correctness fix, no hot-path changes. |
| CHANGELOG category | Fixed |
| CHANGELOG entry (draft) | document_symbols now returns symbols in source order, so a capped list is the first N declarations. |
| Backlog sync | Close rows: [document-symbols-source-order]. |

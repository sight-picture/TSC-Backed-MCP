| Field | Content |
|---|---|
| Route | direct |
| Diagnosis | At HEAD `243a118` `src/worker/handlers/structure.ts`: (1) `emit` uses `n.getStart(sf)` (:73) for every node including the root SourceFile, so the root line skips leading comments (field test: TradeWise `schemas.ts` root reports line 24). (2) Emission is depth-first under one shared `count` (:69, :85-92), so the cap is spent on the first statement's descendants and later statements are omitted. (3) `inRegion` (:67) uses the trivia-free start, so a region on a JSDoc comment line matches no node (the gap). (4) A non-integer `line` hits `LineOutOfRangeError` (:55) instead of `InvalidArgumentError`. |
| Approach | Acceptance (verbatim): each of the four behaviors is fixed or explicitly documented, with a test. Implementation: (1) the root reports `line: 1` (full span, `sf.getFullStart()`), endLine unchanged. (2) allocate the node budget breadth-first: build the tree level by level (queue), so every in-region top-level statement is emitted before any grandchild; keep the `more` accounting on the owning node and `truncated` semantics. (3) region matching uses the JSDoc-inclusive start (`n.getStart(sf, true)`) so a region inside a declaration's JSDoc returns that declaration; document it. (4) non-integer `line`/`endLine` -> `InvalidArgumentError`; out-of-range integers keep `LineOutOfRangeError`. Tests in `test/syntax-tree.test.ts` for all four. |
| Scope | Production 1 (`src/worker/handlers/structure.ts`). Tests 1 (`test/syntax-tree.test.ts`). |
| Tool policy | edit-only |
| Estimated context cost | 30000 |
| Risks | Breadth-first changes which nodes appear for a given cap; existing tests asserting exact trees at small caps must be updated deliberately, not loosened. `cap-upper-bound` may change the syntax-tree cap bounds (`MAX_NODE_CAP`, :19) — a shared-file edge if its deepener scopes `structure.ts`; order them via generations. |
| Validation | `npx vitest run test/syntax-tree.test.ts`; `npx tsc --noEmit -p tsconfig.json`; fast gates `npx vitest run test/structural test/registration.test.ts`; full `npm run typecheck && npm test` (ci_equivalent, at landing). |
| Performance review | N/A — correctness fix, no hot-path changes. |
| CHANGELOG category | Fixed |
| CHANGELOG entry (draft) | get_syntax_tree: the root reports line 1, the node cap is spent breadth-first so later statements are not starved, JSDoc lines resolve to their declaration, and a non-integer line is an InvalidArgument error. |
| Backlog sync | Close rows: [get-syntax-tree-followups]. |

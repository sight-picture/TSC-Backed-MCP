| Field | Content |
|---|---|
| Route | direct |
| Diagnosis | At HEAD `243a118` `src/worker/handlers/navigation.ts:79-85` filters implementation hits with `keep: (_span, hit) => isIdentifierText(hit.text)` to drop contextually-typed expressions (`[new Base()]`), which also drops declarations whose name is quoted (`'x'() {}`) or computed (`[k]() {}`). `isIdentifierText` is `src/core/position.ts:231-233`. |
| Approach | Acceptance (verbatim): implementations declared with a quoted or computed name are returned; the `[new Base()]`-style expression hits stay excluded; a test covers both. Implementation: replace the text-shape filter with a declaration test on the hit's span: keep a hit when the implementation location is a declaration (the compiler `ImplementationLocation.kind` is a declaration kind, not `''`/an expression) — or, if `kind` proves unreliable across TS 5.6-6.x, keep when the node at the span start is the name of a declaration (identifier, string literal or computed property name whose parent is a declaration). Verify the chosen signal on the matrix versions. Keep the edit inside `navigation.ts`; do NOT change `isIdentifierText` (sibling `position-lexer-hardening` rewrites its character class). Test in `test/navigation-tools.test.ts` with fixture members `'quoted'()` and `[computed]()` implementing an interface method, plus the existing `[new Base()]` exclusion. |
| Scope | Production 1 (`src/worker/handlers/navigation.ts`). Tests 1 (`test/navigation-tools.test.ts`) + fixture additions under `test/fixtures/` (the shapes fixture it already uses). |
| Tool policy | edit-only |
| Estimated context cost | 25000 |
| Risks | Adding fixture members can change counts asserted by other tests using the same fixture (`tools-navigation.test.ts`, symbol_search/document_symbols tests); prefer a new fixture file in the same project or update counts deliberately. Conflict edge with `document-symbols-source-order` (same file, different handler). The row anchored `src/core/position.ts`; this approach does not touch it (removes the edge with `position-lexer-hardening`). Matrix: behavior must hold on TS 5.6.3/5.9.3/6.0.3 (`test/matrix`). |
| Validation | `npx vitest run test/navigation-tools.test.ts test/tools-navigation.test.ts`; matrix `npm run test:matrix` if present; `npx tsc --noEmit -p tsconfig.json`; fast gates `npx vitest run test/structural test/registration.test.ts`; full `npm run typecheck && npm test` (ci_equivalent, at landing). |
| Performance review | N/A — correctness fix, no hot-path changes. |
| CHANGELOG category | Fixed |
| CHANGELOG entry (draft) | find_implementations now returns implementations declared with quoted or computed member names. |
| Backlog sync | Close rows: [find-implementations-non-identifier-names]. |

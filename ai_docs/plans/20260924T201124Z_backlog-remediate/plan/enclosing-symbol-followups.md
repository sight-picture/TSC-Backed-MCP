| Field | Content |
|---|---|
| Route | direct |
| Diagnosis | At HEAD `243a118` `src/core/enclosing.ts:44` `SPAN_EXCLUDED_PREFIX` lacks `using`/`await`, so `using x = ...` / `await using x = ...` anchor on the keyword; `lineAnchor` (:51-58) anchors on the first token whenever it is not a listed prefix. The caller `src/worker/handlers/symbols.ts:101` passes `codeIdentifiers(index.text)` — the whole file tokenized per call — although only the requested line's tokens are used. Tests: `test/enclosing.test.ts`. |
| Approach | Acceptance (verbatim): `using`/`await using` prefixes are stepped over; the three listed shapes (`export default class {`, `const {a,b}=o`, multi-line `const {`) have tests; tokenization is bounded to what the anchor needs. Implementation: add `using` and `await` to the stepped-over prefix set (only when followed by `using` for `await`); for destructuring (`const {`), anchor on the first binding name if present on the line, else the line start (document the choice in the doc comment). Bound tokenization in `symbols.ts:101` to the file prefix up to the line end (`codeIdentifiers(index.text.slice(0, index.lineEnd(line)))`) so string/template state is still correct at the line. Tests for all listed shapes. |
| Scope | Production 2 (`src/core/enclosing.ts`, `src/worker/handlers/symbols.ts` one call site). Tests 1 (`test/enclosing.test.ts`). |
| Tool policy | edit-only |
| Estimated context cost | 20000 |
| Risks | Shared file `src/worker/handlers/symbols.ts` with `symbol-info-followups` and `symbol-info-alias-kind` (different handlers) — conflict edge, serialize via generations. The prefix-slice keeps lexer state correct only because `codeIdentifiers` is a forward scanner; `position-lexer-hardening` keeps that property (single-pass). |
| Validation | `npx vitest run test/enclosing.test.ts`; `npx tsc --noEmit -p tsconfig.json`; fast gates `npx vitest run test/structural test/registration.test.ts`; full `npm run typecheck && npm test` (ci_equivalent, at landing). |
| Performance review | N/A — correctness fix, no hot-path changes. |
| CHANGELOG category | Fixed |
| CHANGELOG entry (draft) | enclosing_symbol steps over `using`/`await using` prefixes, anchors destructuring and `export default class` lines correctly, and no longer tokenizes the whole file per call. |
| Backlog sync | Close rows: [enclosing-symbol-followups]. |

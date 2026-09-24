| Field | Content |
|---|---|
| Route | direct |
| Diagnosis | At HEAD `243a118` `src/worker/handlers/symbols.ts:73` sets `kind: quick.kind` from `getQuickInfoAtPosition` at the use site, which answers `alias` for an identifier bound by an import, while `type`/`declaredAt` already resolve through the import (`symbolAt`, and `defs` from `getDefinitionAtPosition` at :66). Behaviour per the detail file: TS 5.6.3/5.9.3/6.0.3 on `test/fixtures/oop/src/use.ts:13`. |
| Approach | Acceptance (verbatim): symbol_info at a use site bound by an import reports the imported declaration's kind (e.g. `interface`), not `alias`; `name` stays the local name; a contract row (test/tool-contracts.ts, use.ts `Shape[]`) pins `kind`. Implementation: when `quick.kind === 'alias'` and the first definition exists, report the definition's `kind` (`DefinitionInfo.kind`, already fetched at :66); fall back to quick-info at the definition position if `kind` is empty on some version. Leave `name` unchanged. Add/adjust the `use.ts` `Shape[]` row in `test/tool-contracts.ts` to expect the declaration kind. |
| Scope | Production 1 (`src/worker/handlers/symbols.ts`). Tests 1 (`test/tool-contracts.ts`). |
| Tool policy | edit-only |
| Estimated context cost | 15000 |
| Risks | Rejected bundle (per the `symbol-info-followups` deepener, Rule 1 split): same handler, different line and regression test. Shared files with `symbol-info-followups` (`symbols.ts`, `test/tool-contracts.ts`) and `enclosing-symbol-followups` (`symbols.ts`); serialized by the conflict graph. Must hold across the matrix (5.6.3/5.9.3/6.0.3). A re-export chain should resolve to the final declaration kind; test one if the fixture has it. |
| Validation | `npx vitest run test/navigation-tools.test.ts` plus whichever suite imports `test/tool-contracts.ts`; `npx tsc --noEmit -p tsconfig.json`; fast gates `npx vitest run test/structural test/registration.test.ts`; full `npm run typecheck && npm test` (ci_equivalent, at landing). |
| Performance review | N/A — correctness fix, no hot-path changes. |
| CHANGELOG category | Fixed |
| CHANGELOG entry (draft) | symbol_info at an imported name now reports the imported declaration's kind (e.g. `interface`) instead of `alias`. |
| Backlog sync | Close rows: [symbol-info-alias-kind]. |

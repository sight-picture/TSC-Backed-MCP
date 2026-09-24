| Field | Content |
|---|---|
| Route | direct |
| Diagnosis | At HEAD `243a118` `src/worker/handlers/hierarchy.ts:126-173`: `projectsSeeing(healthy(state, all), file)` (:149) runs for every direction although only the callers loop (:151-156) uses it, and it is also echoed as `projects` (:170). Callers come from `provideCallHierarchyIncomingCalls`, whose `from` item for a module-level caller has an empty `selectionSpan` at offset 0, so `asHit` (:144-147) reports line 1 with that line's text (field-tested on TradeWise: `{line:1, text:'', src:'import ... from "vitest";', kind:'module'}`); the call site is in the incoming call's `fromSpans`, which is dropped. Tests: `test/callers-callees.test.ts`. |
| Approach | Acceptance (verbatim): `projectsSeeing` runs only when callers are requested; module-level hits carry a meaningful `src`; tests cover cap, an external callee and `both`. Implementation: compute `seeing` only when `direction !== 'callees'`; for `callees`, report `projects: [owner.node.path]`. For a caller whose `from` has an empty/zero-length span (module-level), build the hit from `fromSpans[0]` (the call site) instead, keeping `kind: 'module'`, so `line`/`text`/`src` point at the call. Tests in `test/callers-callees.test.ts`: a module-level caller reports the call-site line; `cap` truncation reports `total`/`omitted`; a callee in an external/lib file is flagged external; `direction: 'both'` returns both sides. |
| Scope | Production 1 (`src/worker/handlers/hierarchy.ts`). Tests 1 (`test/callers-callees.test.ts`). Fixtures: build the test workspace in a per-test mkdtemp root (pattern: `test/navigation-tools.test.ts:120-131`); do NOT edit the shared `test/fixtures/oop` (10 test files depend on it). |
| Tool policy | edit-only |
| Estimated context cost | 25000 |
| Risks | Changing `projects` for `callees` alters the response shape; check `test/tool-contracts.ts` and the tool description in `src/tools/` for `projects` semantics. Whether other hits should also surface `fromSpans` (multiple call sites per caller) is out of scope; note it. Conflict edges: `hierarchy.ts` is the type_hierarchy file too, but `type-hierarchy-followups` was skipped this run. |
| Validation | `npx vitest run test/callers-callees.test.ts`; `npx tsc --noEmit -p tsconfig.json`; fast gates `npx vitest run test/structural test/registration.test.ts`; full `npm run typecheck && npm test` (ci_equivalent, at landing). |
| Performance review | N/A — correctness fix, no hot-path changes. |
| CHANGELOG category | Fixed |
| CHANGELOG entry (draft) | callers_callees now points module-level callers at the call site and skips the cross-project scan when only callees are requested. |
| Backlog sync | Close rows: [callers-callees-followups]. |

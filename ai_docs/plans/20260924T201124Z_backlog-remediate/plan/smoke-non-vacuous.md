| Field | Content |
|---|---|
| Route | direct |
| Diagnosis | At HEAD `243a118` `test/smoke/real-repos.test.ts:124-176`: `project_diagnostics` runs over ONE file (`files: [file]`, :143) and `find_implementations` is asked about whatever symbol was found (:164), and both assertions accept an empty result, so they pass trivially on clean real repos. The suite already gates absent repos (`TSC_MCP_SMOKE_ALLOW_MISSING`, :23). |
| Approach | Acceptance (verbatim): find_implementations is asked about a real interface/class discovered by symbol_search and asserts a non-empty or explicitly-empty verified answer; project_diagnostics runs over the whole workspace and asserts `filesChecked` > 0. Implementation: use `symbolSearch` results filtered to `kind` `interface` or `class` (first match); for an interface, assert `findImplementations` returns >= 1 hit OR, when the repo genuinely has none, cross-check with `findReferences` that no `implements`/`extends` use exists (the "verified empty" branch). Run `projectDiagnostics` without `files` (whole workspace, default mode) and assert `filesChecked > 0` plus internal consistency (`diagnostics.length <= total`). |
| Scope | Production 0. Tests 1 (`test/smoke/real-repos.test.ts`). |
| Tool policy | edit-only |
| Estimated context cost | 15000 |
| Risks | Whole-workspace diagnostics on a large real repo can be slow; keep the per-test timeout generous or cap the result list, not the files checked. The smoke suite needs the sibling repos on this machine; an executor worktree runs it the same way the primary does (absolute repo paths). |
| Validation | `npx vitest run test/smoke/real-repos.test.ts` (repos present); `npx tsc --noEmit -p tsconfig.json`; fast gates `npx vitest run test/structural test/registration.test.ts`; full `npm run typecheck && npm test` (ci_equivalent, at landing). |
| Performance review | N/A — correctness fix, no hot-path changes. |
| CHANGELOG category | Changed |
| CHANGELOG entry (draft) | Smoke tests now assert non-vacuous find_implementations and whole-workspace project_diagnostics answers on real repos. |
| Backlog sync | Close rows: [smoke-non-vacuous]. |

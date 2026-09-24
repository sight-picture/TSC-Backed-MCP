| Field | Content |
|---|---|
| Route | direct |
| Diagnosis | Confirmed at HEAD `e387a04` in `ai_docs/prompts/backlog-sweep-addenda.md`: `hotspot_files` rationale (`:62`) cites `src/host/edit-store.ts` at 261 LOC and `test/edit-store.test.ts` at 546 — live counts are 405 and 789 (`wc -l`, tracked files only; largest tracked production file is still `src/host/edit-store.ts`, largest tracked test file is still `test/edit-store.test.ts`). `changelogConvention` (`:114`) says "No `CHANGELOG.md` or `changelog.d/` exists yet; the first landed initiative creates `CHANGELOG.md` directly" — `CHANGELOG.md` exists with a `## [Unreleased]` section; `changelog.d/` does not. The `hotspot_files: []` conclusion and `changelogConvention: direct` value both still hold. |
| Approach | Acceptance (verbatim): "The addenda's stated file sizes, `changelogConvention` note and `hotspot_files` rationale match the repository at HEAD". Implementation: re-measure at the executor's base (tracked files only: `git ls-files 'src/**/*.ts' \| xargs wc -l`, same for `test/`, excluding `test/fixtures`/`test/matrix` vendored `node_modules`), rewrite the `:62` sentence with the measured numbers and the measurement date, and state the rationale so it does not rot (e.g. "largest tracked production file … as of <date>; re-measure before relying on it"). Rewrite `:114` to: `CHANGELOG.md` exists; each landed initiative's entry goes under `## [Unreleased]` via `bsweep-state.mjs changelog-reconcile`; there is no `changelog.d/`. Keep all fenced machine-read values (`hotspot_files: []`, `changelogConvention: direct`) byte-identical. |
| Scope | Production 0; docs 1 (`ai_docs/prompts/backlog-sweep-addenda.md`). Tests 0. |
| Tool policy | edit-only |
| Estimated context cost | 8000 |
| Risks | The addenda is read by every executor/reviewer of this plan at invocation time; only prose changes, no parsed field changes, so in-flight consumers are unaffected. Sibling initiatives in the same plan grow `src/` files — numbers are "as of" the executor's base, which is acceptable. |
| Validation | Docs-only: re-run the measurement commands and confirm the quoted numbers match; `git diff` shows only the two prose sentences changed. Light gate: `npx vitest run test/structural` not required (no src/ change); CI skips the gate for docs-only changes. |
| Performance review | N/A. |
| CHANGELOG category | Changed |
| CHANGELOG entry (draft) | The backlog-sweep addenda's hotspot sizes and CHANGELOG convention note now match the repository. |
| Backlog sync | Close rows: [sweep-addenda-stale-facts]. |

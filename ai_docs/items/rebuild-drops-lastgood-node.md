# rebuild-drops-lastgood-node — Keep a broken sibling's last-good node across a repair rebuild

**row:** `rebuild-drops-lastgood-node` · **pri:** `Low` · **size:** `M`

## Anchors

- `src/worker/context.ts`
- `src/compiler/project.ts`

## Acceptance

- [ ] When a broken-at-load sibling is repaired and the graph rebuilds, a project that is broken AT THAT MOMENT keeps its last-good hosted node (not a file-less stub), so its files still answer `InvalidTsconfig` and stay in default-mode `unchecked`.
- [ ] A test breaks B mid-session, then repairs C, and asserts B's attribution and last-good behaviour survive the rebuild.

## Evidence

- `refreshProjects` (`src/worker/context.ts` ~78-84) sets `state.projects = undefined` on repair and `buildProjects` re-reads every config fresh; a config that is broken then has no host and its last-good node is lost (files -> NoOwner, dropped from `unchecked`; an intermediate node hides everything below it). — S1 fix-wave re-review (2026-09-23), minor 1.
## Deepener notes (plan 20260924T201124Z_backlog-remediate)

Full stanza fields moved here to keep the plan stanza under the 5120-byte bound. Authoritative for the executor alongside the stanza.

### Diagnosis

Confirmed against live source. A repair of a sibling that had no host sets `state.projects = undefined` (`src/worker/context.ts:157-161`). `projectsOf` then calls `buildProjects` with only an `onBroken` sink (`src/worker/context.ts:104-108`). `buildProjects`' `tolerant` reads every config fresh from disk. A config that is broken at that moment gets a file-less stub `{ references: [], fileNames: [] }` (`src/compiler/project.ts:173-176`). `resolveGraph` skips nodes with no files (`src/core/tsconfig-graph.ts:40`), so the project loses its host even though `refreshProjects` had kept its last-good node (`src/worker/context.ts:136-143`). Effects: (1) its files resolve to `NoOwner`, not `InvalidTsconfig`, via `assertOwnerHealthy` (`src/worker/context.ts:186-189`); (2) default-mode `projectDiagnostics` stops listing its files in `unchecked`, because that loop walks only hosted projects (`src/worker/handlers/diagnostics.ts:204`); (3) for an intermediate config, the stub's `references: []` hides every descendant. The row is accurate. No bundle: each peer was checked and rejected (see Risks).

### Risks

Rejected Rule 1 peers: (a) `noowner-broken-at-build` changes the NoOwner message in `ownerOf`/`resolveIn` (`src/worker/context.ts:207-231`) for a project broken at the FIRST build. That is a different function and a different trigger, because at first build no last-good node exists, so this fix leaves it unsolved. (b) `broken-intermediate-descendants-unnamed` is in the same `tolerant` (`src/compiler/project.ts:168-178`) but covers an intermediate broken at FIRST build, where there is no last-good node to fall back on. This fix restores descendants only for configs that break mid-session. It needs its own reporting change and its own test. (c) `repair-cycle-fails-fanouts` is in the same repair branch but a different statement: the `TsconfigCycle` rethrow at `src/worker/context.ts:165`. One change does not fix both. Shared-file overlap: `project.ts` with (b), `context.ts` with (a) and (c). The conflict graph serializes them. No compile or validate dependency runs in either direction, so `dependsOn` stays empty. Adjacent behaviour to verify: (1) The new host for B is a fresh `ProjectHost`. Its LanguageService re-materializes lazily and its `versions` start empty; pins are keyed by config path (`src/worker/context.ts:24-30`), so they survive. (2) Last-good `references` naming a config that is now missing are reported through `onBroken`, which is acceptable. (3) A repeat `workspace_load` still rebuilds from disk (`src/worker/handlers.ts:72-77`); `test/broken-tsconfig.test.ts:137` pins that, so it is out of scope. Fanout probe, shape A (optional parameter added to `buildProjects`): `rg -l 'buildProjects\('` finds 1 production caller (`src/worker/context.ts:107`) and 7 test callers (`test/project.test.ts`, `test/refresh.test.ts`, `test/rename.test.ts`, `test/request-scoped-sync.test.ts`, `test/matrix/versions.test.ts`, and others). The parameter is optional, so no test caller needs an edit. Production ripple is 2 files (the definition and 1 caller), matching `productionFilesTouched`.

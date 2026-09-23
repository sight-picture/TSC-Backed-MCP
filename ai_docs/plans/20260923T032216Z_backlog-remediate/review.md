# Plan review — `20260923T032216Z_backlog-remediate` (cycle 0, cold adversarial)

| Field | Value |
|---|---|
| Stanza mode | legacy-inline (`stanzaDir` absent with ENOENT — licensed) |
| Schema | `4` (accepted) |
| Initiatives walked | 14 `pending` (0 terminal, 0 `in-review`, 0 `paused-usage-limit`) |
| Cycle | 0 |
| Outcome | **passed-with-warnings** |
| Findings | block 0 · warn 4 · info 5 |
| Anchor verification | **performed** (orders 1, 2, 3 spot-checked; every cited construct resolves) |
| Conflict graph agreement | **true** |

## Summary

The plan is executable. No `block` fires: schema is 4, every initiative closes exactly one row (no Rule 1 exposure), every `estimatedContextTokens` sits at or under half the Rule 5 marker (max 50000 of 80000), every one of the 14 stanzas carries a real fanout probe with cited `grep`/`rg` output, no `fanoutEstimate` is null, no `fanoutOversize` is set, and no 5b under-count exists (the widest gap is `worker-error-codes-over-ipc` at `fanoutEstimate: 4` == `productionFilesTouched: 4`). The `dependsOn` graph has exactly one edge and it is acyclic, in-plan, and correctly directed. The reviewer-rebuilt conflict graph is edge-for-edge identical to the stored one. Roughly 150 `file:line` citations were re-derived against live source and all resolved, most byte-exact.

The four warnings are two genuine Rule 4 two-shape findings and two mechanical C2 wave-conflict adjacencies that the generation partition already neutralises.

### Adjudications requested by the orchestrator, re-derived against live source

1. **Rule 4 on `structural-guard-remainder` — the deepener is right about the facts and the reviewer still warns.** Live source confirms the two-invariant split exactly: `test/structural/guards.test.ts:150` opens the write-chokepoint `describe` and `:175` opens the read-only-annotations `describe` — two separate invariants in two separate blocks; gaps 1–3 land in the first, gap 4 in the second. The detail file carries one Acceptance bullet, which understates it. § 7 row 4 is mechanical: more than one regression shape → `warn`. No split is asked for — both shapes edit the identical two files, production count is 0, Rule 4's file target holds undivided, and § 2's split budget for this run was already spent on `graph-and-ownership-hardening`. `warn` means "proceed, surfaced", which is the correct disposition. The detail file's single bullet is the wrong artefact, not the initiative.
2. **Rule 3 on `worker-error-codes-over-ipc` — coherent, no finding.** 4 production files is at target, not over it, so no forcing shape is owed. The four files are one causal chain along a single IPC path: `src/core/error-codes.ts` (new shared map) → `src/worker/entry.ts:22` (the serializer that drops identity) → `src/host/supervisor.ts:21`/`:62` (wire type and rehydration) → `src/host/server.ts:11` (where the loss becomes client-visible). Widening the reply object type-forces the `Reply.error` change under `strict`; splitting would ship either a wire field nobody reads or a reader for a field nobody sends.
3. **`caps-hardening` → `document-symbols-shape` — edge is real, correctly directed, and honoured.** Caveat stated plainly: the edge is **ordering-conservative, not compile-forced** — `document-symbols-shape`'s destructure compiles against either shape. What it buys is documentation coherence: `document-symbols-shape` writes a tool description and `README.md:13` describing the envelope, and landing it first would make that text stale the moment `caps-hardening` adds `cap`/`omitted` to the same spread. Partition honours it (order 6 in gen 1, order 13 in gen 2).
4. **Stale-anchor honesty — `direct` was the correct route for both.** `src/host/undo-store.ts` is 53 lines; the bare `catch` sits at `:50-52`, so the row's cited `:192-194` is impossible and the stanza says so. `src/host/runtime.ts` is 236 lines; the cold-store restore block is at `:83-89`, not the row's `:74-80`. Both stanzas record the drift in Risks, re-cite the construct correctly, and confirm the defect at HEAD. § 2 routes to `deepen` when a cited anchor *fails to resolve*; here only the line number moved.
5. **`position-check-cost` precedence claim — verified true.** The only two position-rejection assertions in the suite (`test/read-tools.test.ts:51`, `:53`) drive the **owned** `test/fixtures/flat` config root, so no-owner can never fire there; every "No registered project owns" assertion goes through `documentSymbols`, which never calls `checkedPosition`. The precedence flip is genuinely unpinned and the new test pins it.
6. **`utf16-source-text` doc files — genuine deliverable, not shared-file creep.** `AGENTS.md:96` is the one-text-source invariant row; `ai_docs/architecture.md:47` ends "one BOM-stripped text source shared with the compiler adapter". Neither is in § 4's shared set nor the addenda's (empty) `virtually_shared_files`, and no sibling lists either. Making the code true without these two lines would ship a documented invariant the code contradicts.

### One finding the orchestrator did not surface

`edit-store-cleanup`'s detail file carries **two** Acceptance bullets — "No non-null assertions remain in commit" and "The out-of-order retry corner has an explicit test and decision" — two regression shapes in two different functions (`commit`/`stage` vs `#revert`), proven by different tests. Its Scope asserts "No Rule 3 or Rule 4 exemption needed" without acknowledging the question, unlike `structural-guard-remainder`, which reported its own honestly. `warn` under § 7 row 4.

### Split bookkeeping

`graph-and-ownership-hardening` is retired from the backlog with no detail file; its three children (`tsconfig-graph-cycle-coverage`, `ownership-deterministic-candidates`, `registry-error-codes`) are filed at backlog lines 86–88 each carrying `[source: graph-and-ownership-hardening]`, none routed this run. Order 7 absent by design. § 2's one-split budget is fully and correctly spent.

### Process note (no rubric row, no finding)

Eight of the 14 legacy-inline stanzas exceed 5120 bytes (largest: `structural-guard-remainder` at 9078, `position-check-cost` at 8184, `workspace-close-annotation` at 7370). Under the mandated file-mode `stanzaDir` contract, byte 5121 is a hard `status: error`. This plan is legitimately legacy-inline so the bound does not fire, but migrating it to `plan/<id>.md` files would be unreadable by every downstream agent.

## Findings

| Initiative | Severity | Rule | Evidence |
|---|---|---|---|
| `structural-guard-remainder` | warn | 4 | Two regression shapes confirmed live: gaps 1–3 defend the write-chokepoint invariant (`test/structural/guards.test.ts:150`), gap 4 the tool-descriptor/readOnly invariant (`:175`). Detail file carries one Acceptance bullet. Keeping it undivided is defensible — surfaced, not blocking. |
| `edit-store-cleanup` | warn | 4 | Two Acceptance bullets = two shapes: non-null assertions (`src/host/edit-store.ts:151,198,215,216,235`) vs the out-of-order retry corner (`#revert` at `:275-287`). Scope claims no Rule 4 exemption needed without addressing it. |
| `utf16-source-text` | warn | C2 | `C2-wave-conflict`: orders 8 and 9 consecutive, both edit `src/host/edit-store.ts`. Partition already separates them (gen 1 / gen 2). |
| `position-check-cost` | warn | C2 | `C2-wave-conflict`: orders 13 and 14 consecutive, both edit `src/worker/handlers.ts` (disjoint regions). Partition already separates them (gen 2 / gen 3). |
| `position-check-cost` | info | C2 | Degree 2 (edges to orders 6 and 13) with `scheduleHint: null`. |
| `structural-guard-remainder` | info | C2 | Gate coupling the file-overlap graph cannot see: it hardens `test/structural/*`, the gate every other initiative runs, and is co-scheduled in gen 1 with two tool-descriptor-editing siblings. Whichever merges second owns re-running the gate. |
| `edit-store-cleanup` | info | hotspot | Addenda LOC stale: `src/host/edit-store.ts` 261 → **313**, `test/edit-store.test.ts` 546 → **635**. Largest tree file 635 vs the 1000 threshold, so `hotspot_files: []` still holds. |
| `worker-error-codes-over-ipc` | info | anchor | Systematic ±1 citation drift, every construct resolving (`test/rename.test.ts:118`→`:119`; `src/worker/handlers.ts:210`→`:211`; `AGENTS.md:94`→`:93`; `src/host/apply.ts:42-44`→`:41-44`). Locate by construct, not line. |

## Conflict graph (reviewer-rebuilt from Scope `productionFiles` ∪ `testFiles` ∪ `docFiles`)

```json
{
  "edges": [
    { "a": 2,  "b": 12, "sharedFiles": ["test/runtime.test.ts"] },
    { "a": 6,  "b": 14, "sharedFiles": ["test/read-tools.test.ts"] },
    { "a": 8,  "b": 9,  "sharedFiles": ["src/host/edit-store.ts"] },
    { "a": 13, "b": 14, "sharedFiles": ["src/worker/handlers.ts"] }
  ],
  "degrees": { "1": 0, "2": 1, "3": 0, "4": 0, "5": 0, "6": 1, "8": 1, "9": 1, "10": 0, "11": 0, "12": 1, "13": 1, "14": 2, "15": 0 },
  "zeroDegreeInitiatives": [1, 3, 4, 5, 10, 11, 15],
  "conflictGraphSeenOK": true
}
```

Agreement with `state.json.conflictGraph`: **exact**, edge for edge, degree for degree. No `C2-graph-disagreement`.

Near-misses re-derived and correctly excluded: `server-info-indirection` (`src/tools/server-info.ts`) vs `worker-error-codes-over-ipc` (`src/host/server.ts`) are different files — the import relation at `src/host/server.ts:5` is not a scope overlap. `AGENTS.md` is edited only by order 9 while order 12 merely cites it. `README.md` is edited only by order 13. `test/structural/*` is edited only by order 11 though every initiative *runs* it (captured as an info, not an edge).

Generation partition validated against both graphs: gen 1 = orders 1, 2, 3, 4, 5, 6, 8, 10, 11, 15; gen 2 = orders 9, 12, 13; gen 3 = order 14. Every conflict edge crosses a generation boundary, and the single `dependsOn` edge (13 → 6) is honoured. Addenda `parallel_safety.parallelSafe: true`, so gen 1's 10 disjoint initiatives may run parallel.

## Hotspot table

| Hotspot | Adjacent initiatives | Finding |
|---|---|---|
| — | — | Addenda declares `hotspot_files: []`; re-derived live and it still holds (largest file `test/edit-store.test.ts` at 635 LOC, threshold 1000). No hotspot-adjacency check fires. |

## Stale-row table

| Initiative | `backlogRowsClosed` | Present in `ai_docs/backlog.md` | Detail file |
|---|---|---|---|
| all 14 | one row each, id-identical to the initiative id | yes (14/14) | yes (14/14) |

No `stale-row` findings.

## Anchor freshness

`anchorVerification: performed`. Spot-checked the first 3 pending initiatives exhaustively; all resolve, nearly all byte-exact.

| Initiative | Citations checked | Result |
|---|---|---|
| 1 `undo-persist-surface-warnings` | `undo-store.ts:45-53`, `:50-52`, `:42-44`; `apply.ts:24-26`, `:32`, `:34-44`, `:87`, `:92`, `:95`, `:122`, `:123` | all resolve; doc comment is `:41-44` not `:42-44` (±1) |
| 2 `undo-restore-integration-test` | `runtime.ts:83-89`; `apply.ts:24-26`, `:87`, `:122`; `undo-store.ts:13` | all exact |
| 3 `paths-normalize-edge-cases` | `paths.ts:12-16`, `:15`, `:108`, `:123`; `workspace-registry.ts:27-33`, `:32` | all exact |

Opportunistically re-derived beyond the spot-check set and found exact: `caps.ts:7/:9/:10`, `find-references.ts:8/:15`, `handlers.ts:89-96/:158-169/:172/:192/:196/:197/:208`, `splice.ts:16-22/:18-20`, `edit-store.ts:151/:198/:215/:216/:235/:270-274/:278-286/:287`, `entry.ts:22`, `supervisor.ts:6-18/:21/:62`, `server.ts:11/:23/:27`, `server-info.ts:11-16/:15/:17`, `guards.test.ts:150/:175/:196/:198/:204/:209`, `read-tools.test.ts:14/:28/:45-57`, `AGENTS.md:96`, `ai_docs/architecture.md:47`, `README.md:13`, `source-text.ts:1-3`.

## Recommended next step

**Proceed to execute.** No block fires; `readyForExecute` may be set. The four warnings are advisory and none changes what gets built:

1. Do **not** split either Rule 4 warn. § 2's one-split budget is already spent, and splitting `structural-guard-remainder` would manufacture a conflict edge on both of its files for one coherent subject.
2. Both C2 wave conflicts are already resolved by the generation partition — recorded so the executor does not co-schedule them if the partition is recomputed after a status change.
3. Land `structural-guard-remainder` **first or last within gen 1**, not interleaved: it rewrites the gate every other initiative validates against. Whichever tool-descriptor-touching sibling merges second must re-run `npx vitest run test/structural test/registration.test.ts` against the merged main before its own merge.
4. Two initiatives promise follow-on backlog rows they cannot file themselves (`worker-error-codes-over-ipc` for the ad-hoc plain `Error` throws at `src/worker/handlers.ts:93,138,155,230`; `position-check-cost` for `renamePreview`'s unreadable-file masking bug at `:220`). Per § 8 an executor may not edit `ai_docs/backlog.md` — the orchestrator owns filing both rows in reconcile. Do not let them evaporate.

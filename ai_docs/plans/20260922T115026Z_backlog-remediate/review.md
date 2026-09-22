# Plan review — 20260922T115026Z_backlog-remediate (cycle 1, scoped: undo-persist-scratchpad)

**Outcome:** passed-with-warnings · **Findings:** 0 block / 5 warn / 9 info

Re-checked `undo-persist-scratchpad` after the orchestrator amended its Scope to add `test/structural/guards.test.ts` under a `gate-forced-companion` citation (PR #6's implementation-reviewer found the diff legitimately touched the repo's sole-fs-writer structural guard, uncited in the original Scope). Re-verified against live branch source: `undo-store.ts` calls `mkdirSync`/`writeFileSync`; `test/structural/scan.ts`'s `usesFsWriteApi` flags both; the guard's allow-list extension is required and present. Citation holds — Rule 3 `info`.

The amendment was applied via `stanza-merge` rather than the sanctioned `stanza-amend` path, leaving `stanzaHash`/`reviewedStanzaHash`/`fileSetHash` unstamped and no `initiatives[].amendments` record — flagged `warn` (state-contract-4), resolved immediately after by `hash --plan --mark-reviewed` re-stamping the whole plan fresh.

Whole-plan conflict graph rebuilt (mandatory every cycle): adding the guard test file introduces no new edges. The stored graph (previously empty) now agrees with the rebuild — cycle 0's `C2-graph-disagreement` warn is resolved and dropped. The two real `C2-wave-conflict` warns (order 7<->8 over `test/rename.test.ts`; order 8<->9 over `src/host/runtime.ts`) carry forward unresolved — to be handled by generation/scheduling decisions in later waves, not blocking generation 1.

No `block` findings. `undo-persist-scratchpad` clears review; its PR (#6) is ready for a fresh cold implementation-reviewer pass.

---

# Plan review — 20260922T115026Z_backlog-remediate (cycle 0)

**Plan dir:** `ai_docs/plans/20260922T115026Z_backlog-remediate/`
**Outcome:** passed-with-warnings
**Findings:** 0 block / 5 warn / 8 info
**Anchor verification:** performed (first 3 pending initiatives: undo-persist-scratchpad, file-writer-atomic-writes, cross-project-refs-rename — all cited `file:line` spans resolve to the described code, no stale anchors)

## Summary

10 pending initiatives (5 `direct`, 5 `deepen`), all `schemaVersion: 4`, all `rowsClosedCount: 1` (no Rule 1 bundling), all at or under the Rule 3/4 advisory targets, all within the Rule 5 80K token marker, and all Rule 5b fanout probes self-consistent. No `dependsOn` cycles or dangling ids. The one real defect is structural, not per-initiative: `state.json.conflictGraph` was stored empty (never computed for this skeleton) while the live Scope file lists produce 13 shared-file edges across 9 of the 10 initiatives. Two of those edges land on consecutive orders (7<->8 over `test/rename.test.ts`, 8<->9 over `src/host/runtime.ts`) — real cross-initiative file collisions among independently-deepened stanzas, not a plan defect, but they must not silently run as one `parallel` generation.

## Findings

| Initiative | Severity | Rule | Evidence |
|---|---|---|---|
| plan-wide | warn | C2-graph-disagreement | Stored `conflictGraph` empty; rebuilt graph has 13 edges. |
| diagnostics-worker-blocking | warn | C2-wave-conflict | Consecutive order 7<->8 (apply-with-verify) share `test/rename.test.ts`. |
| apply-with-verify | warn | C2-wave-conflict | Consecutive order 7<->8 (diagnostics-worker-blocking) share `test/rename.test.ts`. |
| apply-with-verify | warn | C2-wave-conflict | Consecutive order 8<->9 (load-cleanup-on-projects-failure) share `src/host/runtime.ts`. |
| load-cleanup-on-projects-failure | warn | C2-wave-conflict | Consecutive order 8<->9 (apply-with-verify) share `src/host/runtime.ts`. |
| undo-persist-scratchpad | info | C2 | Degree 4 (orders 5,6,8,9). |
| cross-project-refs-rename | info | C2 | Degree 2 (orders 5,7). |
| read-path-containment | info | C2 | Degree 4 (orders 1,3,8,9). |
| undo-history-bounds | info | C2 | Degree 2 (orders 1,8). |
| diagnostics-worker-blocking | info | C2 | Degree 2 (orders 3,8). |
| apply-with-verify | info | C2 | Degree 6 (orders 1,5,6,7,9,10) — highest-degree node. |
| load-cleanup-on-projects-failure | info | C2 | Degree 3 (orders 1,5,8). |
| readonly-env-strictness | info | C2 | Degree 2 (orders 2,8). |

No `block` findings. No `stale-row`, Rule 1, 3, 3b, 4, 5, 5b, or `deps` findings.

## Reviewer-computed conflict graph

```json
{
  "edges": [
    {"a": 1, "b": 5, "sharedFiles": ["src/host/runtime.ts"]},
    {"a": 1, "b": 6, "sharedFiles": ["src/host/edit-store.ts", "src/host/apply.ts", "test/edit-store.test.ts"]},
    {"a": 1, "b": 8, "sharedFiles": ["src/host/apply.ts", "src/host/runtime.ts"]},
    {"a": 1, "b": 9, "sharedFiles": ["src/host/runtime.ts"]},
    {"a": 2, "b": 10, "sharedFiles": ["src/host/file-writer.ts", "test/file-writer.test.ts"]},
    {"a": 3, "b": 5, "sharedFiles": ["src/tools/find-references.ts"]},
    {"a": 3, "b": 7, "sharedFiles": ["src/worker/handlers.ts"]},
    {"a": 5, "b": 8, "sharedFiles": ["src/host/runtime.ts"]},
    {"a": 5, "b": 9, "sharedFiles": ["src/host/runtime.ts"]},
    {"a": 6, "b": 8, "sharedFiles": ["src/host/apply.ts"]},
    {"a": 7, "b": 8, "sharedFiles": ["test/rename.test.ts"]},
    {"a": 8, "b": 9, "sharedFiles": ["src/host/runtime.ts"]},
    {"a": 8, "b": 10, "sharedFiles": ["src/tools/catalog.ts"]}
  ],
  "degrees": {"1": 4, "2": 1, "3": 2, "4": 0, "5": 4, "6": 2, "7": 2, "8": 6, "9": 3, "10": 2},
  "zeroDegreeInitiatives": [4]
}
```

`conflictGraphSeenOK: false` — stored graph (empty) disagreed with the rebuild above on all 13 edges.

## Recommended next step

Proceed to execution scheduling. Run `bsweep-state.mjs generations` to replace the empty stored `conflictGraph` with a live rebuild before scheduling waves; decide serial vs. parallel for the order-1/5/6/8/9 cluster and the order-7/8 pair with the real overlaps in view. No per-initiative remediation required — every stanza independently passes Rules 1/3/3b/4/5/5b.

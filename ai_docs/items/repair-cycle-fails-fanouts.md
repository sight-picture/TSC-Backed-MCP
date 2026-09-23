# repair-cycle-fails-fanouts — Report a repair-introduced reference cycle in failed instead of failing every fan-out

**row:** `repair-cycle-fails-fanouts` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/worker/context.ts`

## Acceptance

- [ ] A repair that introduces a project-reference cycle does not make every fan-out and `workspace_status` fail: the cycle is reported in `failed` and requests keep answering from the restored project table.
- [ ] A test repairs a broken sibling in a way that creates a cycle and asserts fan-outs still answer and name the cycle.

## Evidence

- `refreshProjects` (`src/worker/context.ts` ~88) restores the old table and then rethrows `TsconfigCycle`, so each later refresh re-attempts the rebuild and every fan-out fails until the cycle is fixed; owner-only reads still work. — S1 fix-wave re-review (2026-09-23), minor 3.

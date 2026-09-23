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

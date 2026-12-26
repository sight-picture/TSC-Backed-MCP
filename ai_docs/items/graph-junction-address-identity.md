# graph-junction-address-identity — Preserve independently selectable graph addresses

**row:** `graph-junction-address-identity` · **pri:** `Medium` · **size:** `M`

## Anchors

- `src/tools/shape.ts`
- `src/worker/handlers/structure.ts`
- `test/matrix/versions.test.ts`
- `test/tool-shape.test.ts`

## Acceptance

- [ ] Load a junction-root workspace with two configured spellings of a self-importing source. Preserve both source and target identities in module_dependencies, including filtered and capped responses. Replay each returned project and file pair when owner checks succeed. Preserve attributed failure on replay when a matching owner fails.
- [ ] Preserve distinct referenced config identities in project_graph, including project selectors, references and failure attribution. Preserve physical containment reporting.
- [ ] Test a third exact import-only Program spelling with multiple healthy physical owners. Preserve failed-owner precedence and reject genuinely ambiguous selectors.
- [ ] Record approved public path changes in an ADR and migration note.

## Evidence

- L2, pre-existing, P2, I5. Two compiler spellings of a file under a linked root collapse to one output address. The 5.6.3, 5.9.3 and 6.0.3 planning probe observed separate self-loops for link/a.ts and real/a.ts. The shared relativizer maps both to a.ts. The grouping at `src/tools/shape.ts:75` loses one independently selectable source. See `test/tool-shape.test.ts:318`.
- The same shortening affects references to ./child.json and ../real/child.json from link/tsconfig.json at `src/tools/shape.ts:40–65`. The distinct config keys share an output spelling. Source-derived variant, verify on a worker.
- `src/worker/handlers/structure.ts:161–166` checks physical owner ambiguity before exact Program membership. A third import-only spelling can fail selection even if all owners are healthy. Source-derived variant, verify on a worker.

## Context

S2 import-cycle plan review, 2026-12-26. One addressability defect across the existing graph reads. Operator approved the graph address policy on 2026-12-26. See the S2 plan. The cycle tool consumes raw facts and has its own contract gate.

| Field | Content |
|---|---|
| Route | direct |
| Diagnosis | Confirmed at HEAD `e387a04`: `onPath` is a `string[]` rescanned with `findIndex((q) => pathKey(q) === k)` on every visit (`src/core/tsconfig-graph.ts:26,31`) — O(depth) per node and it re-derives `pathKey` for every entry each time. Only one cycle test exists (`test/tsconfig-graph.test.ts:51-63`, mutual a↔b) and it asserts only `toContain('/r/a.json')`, not the ordered path; no self or 3+-hop cycle is covered. |
| Approach | Acceptance (verbatim): "Self, mutual and long (3+ hop) reference cycles each have a test asserting `TsconfigCycleError` with the correct ordered cycle path" · "`onPath` membership is tested via a `Set` keyed by `pathKey` instead of a linear `findIndex` scan, with the reported cycle path still in traversal order". Implementation: keep the ordered `onPath: string[]` for reporting and add `onPathKeys: Map<string, number>` (pathKey → index in `onPath`) so membership is O(1) and the slice start is known; push/pop both together. A `Map` keyed by pathKey satisfies "a Set keyed by pathKey" while also yielding the index; a plain `Set` plus `findIndex` only on the (throwing) hit path is equally acceptable. Tests: self (`a → a`) → cycle `['/r/a.json','/r/a.json']`; mutual (`a → b → a`) → `['/r/a.json','/r/b.json','/r/a.json']` (tighten the existing test to `toEqual`); long (`a → b → c → a`, entered via a solution root) → exact ordered path starting at the first repeated node; plus a cycle reached through a second spelling (`/r/sub/../a.json`) still detected. |
| Scope | Production 1 (`src/core/tsconfig-graph.ts`); test 1 (`test/tsconfig-graph.test.ts`). No deletions. |
| Tool policy | edit-only |
| Estimated context cost | 15000 |
| Risks | Reported cycle path must keep the raw spellings as visited (current behavior: `[...onPath.slice(at), p]`), not pathKeys — keep that. `done` short-circuit order (`:33`) must stay after the cycle check. Fanout: `resolveGraph`/`TsconfigCycleError` signatures unchanged → 0 ripple (probe: `rg "resolveGraph\|TsconfigCycleError" src` = tsconfig-graph.ts, error-codes.ts map entry by name, compiler callers — none change). |
| Validation | `npx vitest run test/tsconfig-graph.test.ts`; `npx tsc --noEmit -p tsconfig.json`; fast gate `npx vitest run test/structural test/registration.test.ts`; `npm run typecheck && npm test`. |
| Performance review | Improves cycle detection from O(depth²) to O(depth); not a hot path (graph resolved at load/refresh). |
| CHANGELOG category | Fixed |
| CHANGELOG entry (draft) | tsconfig reference-cycle detection now uses O(1) path membership, and self, mutual and 3+-hop cycles are pinned by tests asserting the exact ordered cycle path. |
| Backlog sync | Close rows: [tsconfig-graph-cycle-coverage]. |

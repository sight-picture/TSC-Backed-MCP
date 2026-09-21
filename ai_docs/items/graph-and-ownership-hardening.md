# graph-and-ownership-hardening — Harden tsconfig graph, ownership and registry

**row:** `graph-and-ownership-hardening` · **pri:** `Low` · **size:** `M`

## Anchors

- `src/core/tsconfig-graph.ts`
- `src/core/ownership.ts`
- `src/core/workspace-registry.ts`
- `test/tsconfig-graph.test.ts`

## Acceptance

- [ ] Cycle detection tested for self, mutual and long cycles; onPath uses a set
- [ ] AmbiguousOwnerError lists candidates in a deterministic order
- [ ] Registry errors carry codes usable by the tool layer

## Evidence

- Deferred minors from the Task 3, 4 and 5 reviews. — whole-branch review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.

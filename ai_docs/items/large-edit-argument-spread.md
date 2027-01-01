# large-edit-argument-spread — Keep all rename locations

**row:** `large-edit-argument-spread` · **pri:** `Medium` · **size:** `S` · **deps:** `large-result-argument-spread`

## Anchors

- `src/worker/handlers/edits.ts`
- `test/broken-tsconfig.test.ts`

## Acceptance

- [ ] Collect large rename batches before deduplication. Preserve alias mapping, order, distinct tail locations and errors. Verify with a regression that fails on the original collector.

## Evidence

L2 pre-existing P2 I5. At 1221a19, src/worker/handlers/edits.ts:43 spreads an unbounded batch into push, so large results can throw RangeError before delivery. Source trace from large-result-argument-spread.

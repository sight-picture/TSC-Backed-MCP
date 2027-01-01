# large-owner-diagnostic-argument-spread — Keep all per-file diagnostics

**row:** `large-owner-diagnostic-argument-spread` · **pri:** `Medium` · **size:** `S` · **verified:** `1221a19a23cbd345b2fb482e59c00cccd578ae31` · **deps:** `large-result-argument-spread`

## Anchors

- `src/worker/context.ts`
- `test/broken-tsconfig.test.ts`

## Acceptance

- [ ] Collect large per-file diagnostic batches. Preserve order, multiplicity, owner errors and per-file yields. Verify with a regression that fails on the original collector.

## Evidence

L2 pre-existing P2 I5. At 1221a19, src/worker/context.ts:497 spreads an unbounded batch into push, so large results can throw RangeError before delivery. Source trace from large-result-argument-spread.

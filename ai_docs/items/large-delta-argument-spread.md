# large-delta-argument-spread — Preserve diagnostic surplus

**row:** `large-delta-argument-spread` · **pri:** `Medium` · **size:** `S` · **verified:** `1221a19a23cbd345b2fb482e59c00cccd578ae31` · **deps:** `large-result-argument-spread`

## Anchors

- `src/core/diagnostics-delta.ts`
- `test/diagnostics-delta.test.ts`

## Acceptance

- [ ] Compare large same-key diagnostic batches in both directions. Preserve surplus order, start preference and multiplicity. Verify with a regression that fails on the original collector.

## Evidence

L2 pre-existing P2 I5. At 1221a19, src/core/diagnostics-delta.ts:46–47 spreads an unbounded batch into push, so large results can throw RangeError before delivery. Source trace from large-result-argument-spread.

# large-include-argument-spread — Track large literal include lists

**row:** `large-include-argument-spread` · **pri:** `Medium` · **size:** `S` · **verified:** `1221a19a23cbd345b2fb482e59c00cccd578ae31` · **deps:** `large-result-argument-spread`

## Anchors

- `src/compiler/config-inputs.ts`
- `test/refresh-cost.test.ts`

## Acceptance

- [ ] Reproduce argument overflow on a large valid include list. Keep directory coverage, order, deduplication, compiler delegation and error behavior. Verify the last distinct directory survives.

## Evidence

L2 pre-existing P2 I5. At 1221a19, config-inputs.ts:109 spreads all literal directories into a call before deduplication, potentially aborting config load. Source trace from large-result-argument-spread. Confirm with a regression before changing the collector.

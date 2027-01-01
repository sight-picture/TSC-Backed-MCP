# diagnostic-summary-tail-accounting — BLOCKED: D8 name/units/zero presence

**row:** `diagnostic-summary-tail-accounting` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/core/diagnostics-summary.ts`
- `test/diagnostics-summary.test.ts`
- `test/diagnostics-tools.test.ts`
- `test/tools-diagnostics.test.ts`

## Acceptance

- [ ] Obtain D8 approval of field name, units (distinct buckets versus diagnostic count) and presence when zero; amended report gives proposed examples.
- [ ] Implement approved omission accounting with exact boundary counts and unchanged total/bySeverity/order; cover20 and21 distinct codes and unequal bucket counts.
- [ ] Prove propagation through both diagnostic tool results; update exact-object assertions and tool-surface documentation.

## Evidence

Reach L2; origin pre-existing; severity P2; route I5. summarize slices byCode at20; >20 distinct codes silently drops buckets. Parent design prohibits silent partial lists. Summary.total counts diagnostics, not distinct codes, so cannot expose omitted buckets. Both host shapers return Summary unchanged. TopFiles already has filesWithDiagnostics distinct-file total; no separate topFiles omission defect asserted.

## Notes

Proposed byCodeOmitted distinct-bucket count always present is not settled. One production module; shared Summary imported by shape.ts and forwarded unchanged. No semantic or sequencing dependency on external metadata.

2027-01-01 review at 8d3121e. Approved always-present byCodeOmitted in units of distinct diagnostic codes including zero. Preserve total and order.

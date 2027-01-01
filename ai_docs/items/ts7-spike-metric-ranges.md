# ts7-spike-metric-ranges — Recompute historical spike ranges

**row:** `ts7-spike-metric-ranges` · **pri:** `Low` · **size:** `S` · **verified:** `1f08dbf51493e33e9c127f227103f00db33ae562`

## Anchors

- `ai_docs/design/2026-09-24-ts7-lsp-spike.md:74`

## Acceptance

- [ ] Memory and latency ranges cover all original runs they claim; cite raw original receipts and aggregation scope. No replacement measurements presented as historical evidence.

## Evidence

L0, pre-existing, P2 allegation, I5: original AC3 alleges ranges omit fix-pass before runs. Current :74 claims both passes. Numeric mismatch not independently confirmed: tracked original #104 tree has no raw receipts. Preserve requirement; find receipts before edits. Original AC3 moved here. No semantic dependency. Bounded search: PR104 body/comments/reviews/review-comments contain no raw receipts; current artifact index has two December16 artifacts; targeted Temp/scratch spike names located no original receipts. BLOCKED on receipt provenance, not universal absence.

## Notes

2027-01-01 review at 8d3121e. Original state.json:214 points to empty session scratchpad and tasks directories. e3208f3 contains only the same aggregate. No stage-matched individual receipts.

# ts7-spike-driver-defects — Preserve spike diagnostics errors

**row:** `ts7-spike-driver-defects` · **pri:** `Low` · **size:** `S`

## Anchors

- `scripts/ts7-lsp-spike.mjs:659`
- `scripts/ts7-lsp-spike.mjs:686`

## Acceptance

- [ ] Backend diagnostics {error}, LSP per-file {error}, and mixed LSP success/error remain error comparisons with original details; never SAME. Real [] versus [] remains successful zero diagnostics.

## Evidence

L0, pre-existing, P2, I5: compare():686-688 converts error objects to empty arrays, falsely matching zero diagnostics. Re-derived at 91d2bd8; same mechanism affects both sides. Original AC2 retained; AC1/AC3 moved to companions.

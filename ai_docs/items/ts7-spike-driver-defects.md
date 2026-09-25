# ts7-spike-driver-defects — Fix the TS 7 spike driver POSIX and error-diff gaps

**row:** `ts7-spike-driver-defects` · **pri:** `Low` · **size:** `S`

## Anchors

- `scripts/ts7-lsp-spike.mjs`
- `ai_docs/design/2026-09-24-ts7-lsp-spike.md`

## Acceptance

- [ ] On Linux a clean run reports `leftover pids: []` and exits 0.
- [ ] A backend `{error}` diagnostics result diffs as error-on-one-side, never SAME.
- [ ] The memory/latency ranges in the design doc cover every run they claim to.

## Evidence

- HEAD `scripts/ts7-lsp-spike.mjs:292` `execFileSync('ps', ['-o', 'pid=', '--ppid', String(pid)], ...)` inside a catch returning null; `:687` `diffHits(lDiag, Array.isArray(bDiag) ? bDiag : bDiag ? [] : undefined)`. Reviewer (cycle 1, #104): design doc :64 ranges omit the fix-pass `before` runs.

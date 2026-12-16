# ts7-spike-posix-clean-pids — Report clean Linux spike cleanup

**row:** `ts7-spike-posix-clean-pids` · **pri:** `Low` · **size:** `S` · **verified:** `1f08dbf51493e33e9c127f227103f00db33ae562`

## Anchors

- `scripts/ts7-lsp-spike.mjs:282`
- `scripts/ts7-lsp-spike.mjs:751`

## Acceptance

- [ ] Actual Linux clean spike run reports leftover pids: [] and exits 0; live children remain detectable and enumeration failure remains unknown.

## Evidence

L0, pre-existing, P2, I5: ps --ppid with no matches exits nonzero; catch returns null; main exits 2. Original AC1 moved here. WSL Ubuntu and ps verified; Linux node unavailable in initial command-v probe. No clean Linux run claimed. No semantic dependency; root schedules after diagnostics merge because the script anchor overlaps.

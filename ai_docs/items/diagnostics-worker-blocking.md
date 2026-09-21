# diagnostics-worker-blocking — Stop diagnostics collection blocking the worker

**row:** `diagnostics-worker-blocking` · **pri:** `Medium` · **size:** `M`

## Anchors

- `src/compiler/edits.ts`
- `src/worker/handlers.ts`
- `test/rename.test.ts`

## Acceptance

- [ ] Large previews do not stall other requests, or diagnosticsBefore is bounded/lazy with an explicit flag
- [ ] The apply-time delta still compares like with like

## Evidence

- Measured on C:/Code-Repo/TradeWise/frontend. — inline-phase review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.

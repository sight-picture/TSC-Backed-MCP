# worker-error-codes-over-ipc — Carry structured error codes across the worker IPC

**row:** `worker-error-codes-over-ipc` · **pri:** `Low` · **size:** `M`

## Anchors

- `src/worker/entry.ts`
- `src/host/supervisor.ts`
- `test/supervisor.test.ts`

## Acceptance

- [ ] Errors thrown in the worker keep name and code across IPC and are re-thrown host-side as typed errors

## Evidence

- Observed in the MCP end-to-end test: error class is lost for worker-side failures. — whole-branch review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.

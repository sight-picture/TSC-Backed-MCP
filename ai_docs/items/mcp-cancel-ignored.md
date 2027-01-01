# mcp-cancel-ignored — Honor notifications/cancelled

**row:** `mcp-cancel-ignored` · **pri:** `Medium` · **size:** `M` · **historical verified claim:** `7e2fcfd984c1ca950e42c757f3e52c1f7d725573`

## Anchors

- `src/host/server.ts`
- `src/host/runtime.ts`
- `src/host/supervisor.ts`
- `src/worker/entry.ts`
- `test/mcp-e2e.test.ts`

## Acceptance

- [ ] A cancelled in-flight `workspace_diagnostics` on a cold 500-file workspace stops within a bounded time and a following `workspace_status` is not delayed by it (BP-T-16).
- [ ] The cancelled request gets no response (BP-T-15 stays passing); cancels for an unknown or finished id stay silent.
- [ ] An e2e test cancels a slow call and asserts the worker is free; a cancel of a mutating apply is documented as not interruptible once writes began.

## Classification

L1 / pre-existing / P2 / I5. Cancelling a compiler read does not reach application work, which can keep consuming worker time.

## Evidence

- Historical [c7b.json](../audits/20261205-0003/raw/c7b.json) cancelTrials: follow-up workspace_status took 4275 ms after cancel versus 2858 ms uncancelled (one trial each). This does not prove the cancelled job completed or establish a latency bound.
- Historical [08_mcp_bpa.md](../audits/20261205-0003/08_mcp_bpa.md), BP-T-16; [c7.json](../audits/20261205-0003/raw/c7.json) cancelCallResult records response suppression, not worker completion.
- Source review at 7283edc: src/host/server.ts:96 ignores handler extra.signal; runtime/supervisor/worker entry have no cancellation plumbing. SDK 1.32.2 protocol.js suppresses aborted responses without stopping application work.

- [Recovery appendix](../audits/20261205-0003/recovery.md) supersedes unsupported historical interpretations. Source and locked SDK inspection occurred on 2026-12-10; no runtime replay was performed. The original verified SHA is retained as a historical claim, not fresh validation.

## Context

Individual compiler calls are synchronous, but src/worker/entry.ts:19-21, src/worker/handlers/diagnostics.ts:59 and src/worker/context.ts:422 already yield between files. Decide bounded cancellation, the worker communication seam and write atomicity before coding (V3); an IPC-only cooperative design is not established by this audit.

## Notes

2026-12-10 decision checkpoint: unchanged base 5bb756b, real SDK + forked TS 5.9.3 worker over 500 normal files; after explicit cancel, the original diagnostics operation still completed filesChecked=500 while SDK suppressed its reply. Following status returned after 439.6 ms with one request pending; worker completed after 510.8 ms. These are one observational run, not a latency guarantee. All captured workers were reaped. A fresh-reviewed plan needs V3 approval for per-request cooperative IPC stopping at existing diagnostic-file checkpoints, after the current synchronous compiler call (no hard deadline or preemption of wholly synchronous reads); D6 approval for 12 files/one new module; and explicit lifecycle policy: close before deferred forwarding drains normally, already-forwarded cancellation stays effective while EOF waits cleanup, and admitted load/close/apply/revert plus maintenance finish safely. Approval questions sent; no answer assumed, no implementation. SDK falsy-ID guard is separately tracked by mcp-cancel-falsy-request-id. Original acceptance remains unchanged pending the operator decision.

2027-01-01 review at 8d3121e. Operator approved ordinary cooperative cancellation. Stop at the next diagnostic-file checkpoint after worker delivery. Preserve admitted writes, cleanup and EOF drain. No hard compiler preemption.

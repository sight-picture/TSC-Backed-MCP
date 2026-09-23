# handlers-ad-hoc-error-class — Give handler-local failures a named error class

**row:** `handlers-ad-hoc-error-class` · **pri:** `Low` · **size:** `M`

## Anchors

- `src/worker/handlers.ts`
- `src/core/error-codes.ts`

## Acceptance

- [ ] The handler-local argument-validation and unknown-kind failures throw a named error class that `errorCodeOf` maps to a real `WorkerErrorCode`, instead of a plain `Error` that can only ever resolve to `'Unknown'`

## Evidence

- `src/worker/handlers.ts` carries several bare `throw new Error(...)` sites (position range, `invalidate` and `diagnostics` argument validation, unknown request kind, the new cannot-read failure). None has a class, so after `worker-error-codes-over-ipc` shipped structured codes across the IPC boundary these remain permanently unclassifiable: `errorCodeOf` keys on `e.name`, which is `'Error'` for all of them. — plan-deepener on PR #27 and the position-check-cost executor, backlog-remediate run 20260923T032216Z

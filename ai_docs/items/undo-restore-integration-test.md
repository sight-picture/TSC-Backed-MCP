# undo-restore-integration-test — Add a Runtime-level integration test for undo-state restore-across-restart

**row:** `undo-restore-integration-test` · **pri:** `Medium` · **size:** `S`

## Anchors

- `src/host/runtime.ts`
- `test/runtime.test.ts`

## Acceptance

- [ ] A test sets `TS_MCP_STATE_DIR` to a tmp dir, drives `Runtime.load` -> commit -> `revertLast` through a first `Runtime` instance, then loads the same `configPath` in a second `Runtime` instance and asserts the restored `EditStore`'s `seq`/records prevent sequence reissue

## Evidence

- `Runtime.load()`'s cold-store `loadUndoState`-then-construct branch (`src/host/runtime.ts:74-80`) and `apply.ts`'s `configPath`-gated `persistUndoState` calls have no automated test exercising the full wiring end-to-end; only the underlying `EditStore`/`undo-store.ts` primitives are unit-tested (`test/undo-store.test.ts`), and the integration path is deferred to a manual restart test per the `undo-persist-scratchpad` stanza's Validation. `test/runtime.test.ts` calls `load()` repeatedly but never sets `TS_MCP_STATE_DIR` or asserts on restored undo state. — implementation-reviewer finding on PR #6, backlog-remediate plan 20260922T115026Z closeout

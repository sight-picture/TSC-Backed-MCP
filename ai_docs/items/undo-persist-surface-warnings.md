# undo-persist-surface-warnings — Surface undo-state persist failures as ApplyResult warnings

**row:** `undo-persist-surface-warnings` · **pri:** `Medium` · **size:** `M`

## Anchors

- `src/host/apply.ts`
- `src/host/undo-store.ts`

## Acceptance

- [ ] A `saveUndoState` failure (e.g. unwritable `TS_MCP_STATE_DIR`) surfaces as a warning string on the commit/revert `ApplyResult`, mirroring `invalidate()`'s existing warning pattern
- [ ] Existing commit/revert behavior is unchanged when persistence succeeds or `configPath` is unset

## Evidence

- `persistUndoState` (`src/host/apply.ts:24-26`) calls `saveUndoState`, whose catch block (`src/host/undo-store.ts:192-194`) discards the error entirely with no return value, while the sibling `invalidate()` in the same file (`apply.ts:34-44`) returns a `warnings` array on failure that callers consume. — implementation-reviewer finding on PR #6 (undo-persist-scratchpad), backlog-remediate plan 20260922T115026Z closeout

# type-hierarchy-test-supervisor-cleanup — Dispose every hierarchy test worker

**row:** `type-hierarchy-test-supervisor-cleanup` · **pri:** `Low` · **size:** `S` · **verified:** `3ca5041adb1907748fdc1ba2819da447de9f9808`

## Anchors

- `test/type-hierarchy.test.ts:13-24`

## Acceptance

- [ ] Track or reuse every test-owned supervisor. Dispose all owned workers after a test, including tests that query twice or fail.
- [ ] Verify the multiple-query case leaves no helper-owned worker after teardown.

## Evidence

- Pre-existing, L0, P2, I5. The helper overwrites the stored supervisor when a test calls the helper a second time. Teardown sees only the last supervisor.
- `test/type-hierarchy.test.ts:51-57` exercises multiple calls. Earlier children exit once parent IPC disconnects (`src/worker/entry.ts:36-38`). This is independent from the symbol-search test helper.

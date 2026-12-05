# symbol-search-test-supervisor-cleanup — Dispose every symbol-search test worker

**row:** `symbol-search-test-supervisor-cleanup` · **pri:** `Low` · **size:** `S` · **verified:** `6ba15e4f4cb4bb39fc70d46dfe3228108a2584ca`

## Anchors

- `test/symbol-search.test.ts:8-22`

## Acceptance

- [ ] Track every supervisor created by the helper and await their disposal even when the test queries more than once or fails.
- [ ] Verify a multiple-query case leaves no helper-owned workers after teardown.

## Evidence

- Pre-existing, L0, P2, I5. A second call to the test helper overwrites the stored supervisor. Teardown therefore disposes only the last instance, and the earlier child persists until IPC disconnect.
- `test/symbol-search.test.ts:70-81,143-157` covers multiple calls, and `src/worker/entry.ts:38` handles disconnect.

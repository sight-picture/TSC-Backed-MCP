# resolver-noresolve-fixture-setup-cleanup — Clean up partial no-compiler test fixtures

**row:** `resolver-noresolve-fixture-setup-cleanup` · **pri:** `Low` · **size:** `S` · **verified:** `3ca5041adb1907748fdc1ba2819da447de9f9808`

## Anchors

- `test/resolve-typescript.test.ts:21-44`

## Acceptance

- [ ] Register ownership of the temporary no-compiler fixture before helper assertions can throw.
- [ ] Verify a deliberate setup assertion failure removes only the owned directory and preserves the normal no-compiler assertion.

## Evidence

- Pre-existing, L2, P2, I5. The helper creates a directory and checks its resolution ancestry before returning it. If the check throws, the caller has no path to remove.
- Independent resolver cleanup review confirmed the separate scope. The fake-module helper uses a different creation and teardown path.

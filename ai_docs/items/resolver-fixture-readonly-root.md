# resolver-fixture-readonly-root — Handle read-only root in the resolver fixture

**row:** `resolver-fixture-readonly-root` · **pri:** `Low` · **size:** `S`

## Anchors
- test/resolve-typescript.test.ts:21
- test/resolve-typescript.test.ts:48

## Acceptance
- [ ] The existing missing-compiler case exercises native/EACCES/EPERM/EROFS allocation; EROFS fails with the old policy and passes via real tmpdir fallback, preserving MODULE_NOT_FOUND and attempted-chain assertions; unrelated errors propagate without fallback.

## Evidence
L0; origin pre-existing allocator errno omission retained unchanged by PR211 (git show18003b6 confirms); P1; I4. Read-only filesystem root throws EROFS in scratchWithoutTypeScript before resolver assertions execute, breaking full macOS CI. Saved PR228 run49777643171 failed-log lines695–706 quotes EROFS mkdtemp '/tsc-mcp-noresolve-XXXXXX'. Fresh e3f94eb test source :24–28 catches only EACCES/EPERM. Sole root-first/fallback allocator; fake module allocator :172 has a different purpose and no absence guarantee.

## Context
Independent Small prerequisite to ci-macos-leg. Required test-local allocator argument; sole caller updated explicitly. Inject first-call errno only, then real allocation. Keep unrelated node_modules/.vite and real require.resolve MODULE_NOT_FOUND guard. Unexpected ENOSPC identity and single allocation checked against actual helper. No mocked resolver, catch-all policy, production changes or new mechanism.

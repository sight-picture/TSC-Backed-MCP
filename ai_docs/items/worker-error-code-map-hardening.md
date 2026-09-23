# worker-error-code-map-hardening — Harden the worker error-code map

**row:** `worker-error-code-map-hardening` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/core/error-codes.ts`
- `test/supervisor.test.ts`

## Acceptance

- [ ] `errorCodeOf` returns `'Unknown'` for an Error whose `name` is an `Object.prototype` key (`toString`, `constructor`, `valueOf`, `hasOwnProperty`) — prototype-safe lookup via `Object.create(null)` or `Object.hasOwn`
- [ ] A table-driven test asserts the code for all seven worker-reachable error classes, so renaming any of them fails a gate instead of silently degrading to `'Unknown'`

## Evidence

- `src/core/error-codes.ts:38` is `const mapped = CODE_BY_ERROR_NAME[e.name];` against an object-literal map, so an inherited key resolves to a function rather than `undefined` and is returned as a `WorkerErrorCode`; over the fork JSON IPC it then serializes away and reaches the client as `[undefined]`. Latent, since it needs an Error named after a prototype key. Separately the map couples to the seven classes by bare string literal with no compile-time link, and only five codes are exercised by the new tests. — implementation-reviewer on PR #27, backlog-remediate run 20260923T032216Z

| Field | Content |
|---|---|
| Route | direct |
| Diagnosis | At HEAD `243a118` `src/worker/handlers.ts:100-103` `dispatch` serves `boom` (throws a simulated compiler assertion) and `crash` (`process.exit(7)`) unconditionally, so any request that reaches a production worker with those kinds kills or faults it. Users: `test/supervisor.test.ts:28,48,62,70,77` and `test/runtime.test.ts:116` (`crash`). `test/runtime.test.ts:231-233` passes `kind: 'boom'` as a request ARG to `documentSymbols`, not as the request kind, so it is unaffected. Forked workers inherit `process.env` (`src/host/supervisor.ts:68` passes no `env`), so an env gate set in the test process reaches them. |
| Approach | Acceptance (verbatim): the `boom` and `crash` request kinds are served only under a test gate (e.g. an env flag the tests set), never by a production worker; the tests that use them still pass with the gate set, and a test pins that an ungated worker answers UnknownRequest. Implementation: in `dispatch`, serve `boom`/`crash` only when `process.env.TS_MCP_DEBUG_KINDS === '1'`; otherwise fall through to the registry lookup, so they throw `UnknownRequestKindError` like any unknown kind. Set the flag for the suite in `vitest.config.ts` `test.env` (inherited by forked workers). Add a supervisor test that spawns a worker with the flag deleted from its env and asserts `boom` rejects with the UnknownRequest code. Do NOT document the flag as a user knob (test-only); a one-line comment at the gate is enough. |
| Scope | Production 1 (`src/worker/handlers.ts`). Config 1 (`vitest.config.ts`). Tests 1 (`test/supervisor.test.ts`, extended). |
| Tool policy | edit-only |
| Estimated context cost | 20000 |
| Risks | A test that spawns a worker with a custom `env` (if any) would lose the flag; grep for `env:` in `fork`/Supervisor test setups. `test/structural` guards bare throws in `src/worker/handlers/` only; `handlers.ts` keeps the existing `throw new Error` for boom deliberately (it simulates a compiler assertion) and is out of that guard's scope. Conflict edges: `src/worker/handlers.ts` only; `runtime-read-dead-code` edits `test/runtime.test.ts`, not this file set. |
| Validation | `npx vitest run test/supervisor.test.ts test/runtime.test.ts`; `npx tsc --noEmit -p tsconfig.json`; fast gates `npx vitest run test/structural test/registration.test.ts`; full `npm run typecheck && npm test` (ci_equivalent, at landing). |
| Performance review | N/A — correctness fix, no hot-path changes. |
| CHANGELOG category | Security |
| CHANGELOG entry (draft) | Workers no longer serve the test-only `boom`/`crash` request kinds unless `TS_MCP_DEBUG_KINDS=1` is set; production workers answer them as unknown. |
| Backlog sync | Close rows: [worker-debug-kinds]. |

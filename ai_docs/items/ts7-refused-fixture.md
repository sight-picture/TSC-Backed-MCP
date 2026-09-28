# ts7-refused-fixture — Move the always-refused test workspace off the repo root

**row:** `ts7-refused-fixture` · **pri:** `High` · **size:** `S`

## Anchors

- (new) `test/helpers/refused-workspace.ts`
- `test/runtime.test.ts:109-112`
- `test/supervisor.test.ts:88-93`

## Acceptance

- [ ] A shared helper in `test/helpers/refused-workspace.ts` builds a scratch workspace that every backend refuses. It is a copy of `test/fixtures/flat` whose own `node_modules/typescript` is a stub reporting a version below `MIN_TS_VERSION`; the resolver finds that stub before `test/fixtures/node_modules`. The helper asserts the stub's version is below `MIN_TS_VERSION`, and each caller removes the workspace in its own cleanup.
- [ ] `test/runtime.test.ts:109-112` loads that workspace instead of `resolve('tsconfig.json')`. It still asserts that the load rejects naming the supported range and that `rt.list()` is empty. The title no longer says "(7.x)".
- [ ] `test/supervisor.test.ts:88-93` spawns `ws_bad` on it. It still asserts that the error names `ws_bad` and that a later request says the workspace is not loaded. The comment about the repo root's `typescript@7` goes.
- [ ] `npx vitest run` passes.

## Evidence

- Third cold review, 2026-09-28: three tests use this repo's root tsconfig (devDependency `typescript` 7.0.2) as the workspace that must be refused. They are `test/runtime.test.ts:109-112` (`rt.load(resolve('tsconfig.json'))` must reject `/supported range/`), `test/supervisor.test.ts:88-93` (comment `:90`: the root "only has typescript@7, which the version ceiling refuses") and `test/mcp-e2e.test.ts:185-190`. Once `ts7-version-dispatch` loads TS 7, each load succeeds and each test fails. Each guards a real failure path: no half-registered workspace, an attributable spawn failure, and the error class and code crossing IPC. Each therefore needs a workspace that stays refused, not deletion.
- Probe, 2026-09-28, against the worktree's built worker: a copy of `test/fixtures/flat` with `node_modules/typescript/index.js` exporting `version: '5.0.4'`. `Supervisor.spawn('ws_bad', …)` rejected with `TsResolutionError: [ws_bad] typescript supported range is >=5.6.0 <7.0.0; found 5.0.4 …`, and a later `ping` answered "Workspace ws_bad is not loaded". `Runtime.load` rejected the same way and `rt.list()` was `[]`. A below-floor version stays refused after dispatch (`ts7-version-dispatch` Acceptance bullet 1).
- The worker resolves `typescript` with `require.resolve('typescript', { paths: [tsconfigDir] })` (`src/compiler/resolve-typescript.ts:92`), so the nearest `node_modules` wins: a stub inside the workspace shadows `test/fixtures/node_modules`.

## Context

- Unblocked. `ts7-refusal-actionable` and `ts7-version-dispatch` depend on it. The third test (`test/mcp-e2e.test.ts:185-190`) moves in `ts7-refusal-actionable`, which rewrites those lines when it gives the version refusal its own class and code.
- `test/resolve-typescript.test.ts:98-105` and `test/matrix/versions.test.ts:95-101` also use the root's TypeScript 7. They stay: they are `ts7-version-dispatch`'s own flip targets.

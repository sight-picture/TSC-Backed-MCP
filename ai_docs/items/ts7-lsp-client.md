# ts7-lsp-client — LSP client for a workspace's own `tsc --lsp --stdio` (TS 7)

**row:** `ts7-lsp-client` · **pri:** `High` · **size:** `M`

## Anchors

- (new) `src/lsp/client.ts`
- (new) `src/lsp/native-tsc.ts`
- `src/core/error-codes.ts`
- (new) `test/lsp-client.test.ts`
- `test/error-codes.test.ts`
- `test/structural/guards.test.ts:277-290`

## Acceptance

- [ ] Content-Length JSON-RPC framing over stdio with request/response correlation, notification dispatch and a per-request timeout.
- [ ] Lifecycle: `initialize` negotiates `general.positionEncodings: ['utf-16']` and records `serverInfo.version`. Close is bounded: `shutdown` (with `params` omitted, since `params: null` fails `InvalidParams`), then `exit`, then kill on timeout. Exit code 1 after `exit` is not an error.
- [ ] The client answers every server-to-client request, so the server never blocks: `workspace/configuration` gets an array of nulls, `client/registerCapability` gets null, and `workspace/applyEdit` gets `{applied: false}` (the client never writes; see the spawner bullet). It drains `window/logMessage` and pushed `textDocument/publishDiagnostics`.
- [ ] Native-exe resolution from the workspace's own `typescript` package: the platform package's `tsc` binary, or the package's own exe-path helper. Both are package-internal (not in `exports`), so a test pins the resolution against the installed 7.x package.
- [ ] Returned URIs (`file:///c%3A/...`, lowercase drive, encoded colon) normalize through `pathKey` before any comparison with host paths.
- [ ] Method-not-found, a request timeout and a closed transport each surface as a named, coded error in the worker error-code map, never as `Unknown` or a crash, and a test pins the class and code of each. These tests are needed because the bare-throw guard matches only `throw new Error(` (`test/structural/scan.ts:295-297`). It cannot see `reject(new Error(...))`, the usual idiom for a map of pending requests. `src/lsp/` contains no `throw new Error(`, because `ts7-read-tools` extends that guard to scan it.
- [ ] The map also gains a backend-unsupported code (for example `UnsupportedOnBackend`). Its error names the tool, the workspace's TypeScript version and the row that will fill the gap. `ts7-version-dispatch` raises it for tools with no LSP handler, `ts7-read-tools` raises it for `find_references` with `only` set, and `ts7-unstable-gaps` reuses it for its version guard. Each new code gets a row in the anchored error-code test.
- [ ] The structural guard "nothing shells out" (`test/structural/guards.test.ts:277-290`) scans all of `src/` and allows only the worker supervisor. The module that spawns the native `tsc` joins `ALLOWED_SPAWNERS`. A comment there explains why the exemption keeps the write chokepoint intact. The executable is resolved from the workspace's own `typescript` package, never from a request argument or `PATH`. The argument list is fixed (`--lsp`, `--stdio`) and no shell is used. The client gives the server no way to write: it refuses `workspace/applyEdit`, and rename edits reach disk through `FileWriter` (`ts7-rename-pipeline`). The guard's staleness assertion (`:287-288`) also checks that the new module really spawns.
- [ ] Tests spawn the repo's own `typescript@7` server and cover the handshake, a request round trip, an answered server-to-client request, and a bounded close that leaves no process behind. Each run leaves the fixture tree byte-identical.

## Evidence

- Spike `ai_docs/design/2026-09-24-ts7-lsp-spike.md` § Protocol and process findings (`:83-93`) and § Acceptance questions UTF-16 row (`:62`): GO for a `tsc --lsp` backend. 2/22 first-pass and 2/10 fix-pass runs got no `shutdown` response within 10 s.
- `ai_docs/design/2026-09-24-ts7-lsp-spike.md:99` lists this row in the sized plan ("the orchestrator files them"); it was never filed until the 2026-09-27 retrospective.
- Fourth cold review, 2026-09-28: `test/structural/guards.test.ts:277-290` fails any `src/` module other than the worker supervisor that touches `node:child_process`, and `srcFiles` (`test/structural/scan.ts:17-22`) walks all of `src`. So `npx vitest run` would fail as soon as this row spawned `tsc --lsp --stdio` from `src/lsp/`, and no row anchored the guard. The guard's comment (`:278-281`) states the invariant it protects: a spawned process can write anywhere, and the fs rules cannot see it. The single existing exemption forks this package's own worker entry, with no command and no shell.
- Same review: the bare-throw guard scans only `src/worker/handlers/` (`test/structural/read-surface.test.ts:139`) and matches only `throw new Error(` (`test/structural/scan.ts:295-297`). The failure-mode tests above therefore carry the "never `Unknown`" property until `ts7-read-tools` widens the scope and `bare-throw-guard-scope` widens the forms.

## Context

- Gates the TS 7 backend: `ts7-workspace-model` depends on it; `ts7-read-tools`, `ts7-rename-pipeline`, `ts7-unstable-gaps` and `ts7-version-dispatch` follow. Decision: `docs/adr/0001-typescript-7-support.md`.
- High: the server refuses every TS 7 workspace, including this repo's own (devDependency `typescript ^7.0.2`); 19 refusals across 4 sessions pushed agents to grep.
- The spike driver `scripts/ts7-lsp-spike.mjs` is throwaway; lift its framing and lifecycle knowledge, not its code shape. Its defects are tracked in `ts7-spike-driver-defects`.

## Notes

- PR #149 implemented a dormant transport pinned to TypeScript 7.1.1-rc. The mandatory exact merged-main a8bef0e Windows gate failed LSP session 5: expected [1, null], observed [null, SIGKILL]. A single instrumented run had 32 clean sessions and did not establish the cause. It cannot clear the initial failure.
- PR #154 reverted all nine paths in #149 and passed the required exact-head Windows and Ubuntu gate. The earlier 7.0.2 watcher panic is a separate upstream issue. Resume only with evidence for the forced-kill failure and a correct bounded lifecycle fix or verified compiler release. Preserve strict shutdown and actual process-exit assertions.

2027-01-01 review at 8d3121e. npm gitHead comparison 7528064 (7.1.1-rc) to 715a8bf (7.1.2) returned 13 commits. No verified shutdown correction or session 5 diagnosis. Preserve strict exit assertions.

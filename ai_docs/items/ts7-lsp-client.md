# ts7-lsp-client — LSP client for a workspace's own `tsc --lsp --stdio` (TS 7)

**row:** `ts7-lsp-client` · **pri:** `High` · **size:** `M`

## Anchors

- (new) `src/lsp/client.ts`
- (new) `src/lsp/native-tsc.ts`
- `src/core/error-codes.ts`
- (new) `test/lsp-client.test.ts`
- `test/error-codes.test.ts`

## Acceptance

- [ ] Content-Length JSON-RPC framing over stdio with request/response correlation, notification dispatch and a per-request timeout.
- [ ] Lifecycle: `initialize` negotiates `general.positionEncodings: ['utf-16']` and records `serverInfo.version`. Close is bounded: `shutdown` (with `params` omitted, since `params: null` fails `InvalidParams`), then `exit`, then kill on timeout. Exit code 1 after `exit` is not an error.
- [ ] Server-to-client requests are answered so the server never blocks: `workspace/configuration` → an array of nulls, `client/registerCapability` → null. `window/logMessage` and pushed `textDocument/publishDiagnostics` are drained.
- [ ] Native-exe resolution from the workspace's own `typescript` package: the platform package's `tsc` binary, or the package's own exe-path helper. Both are package-internal (not in `exports`), so a test pins the resolution against the installed 7.x package.
- [ ] Returned URIs (`file:///c%3A/...`, lowercase drive, encoded colon) normalize through `pathKey` before any comparison with host paths.
- [ ] Method-not-found and transport failures surface as named, coded errors in the worker error-code map, never an `Unknown` or a crash.
- [ ] The map also gains a backend-unsupported code (for example `UnsupportedOnBackend`). Its error names the tool, the workspace's TypeScript version and the row that will fill the gap. `ts7-version-dispatch` raises it for tools with no LSP handler, and `ts7-unstable-gaps` reuses it for its version guard. Each new code gets a row in the anchored error-code test.
- [ ] Tests spawn the repo's own `typescript@7` server: handshake, a request round-trip, a server-to-client request answered, bounded close with no leftover process.

## Evidence

- Spike `ai_docs/design/2026-09-24-ts7-lsp-spike.md` § Protocol and process findings (`:83-93`) and § Acceptance questions UTF-16 row (`:62`): GO for a `tsc --lsp` backend. 2/22 first-pass and 2/10 fix-pass runs got no `shutdown` response within 10 s.
- `ai_docs/design/2026-09-24-ts7-lsp-spike.md:99` lists this row in the sized plan ("the orchestrator files them"); it was never filed until the 2026-09-27 retrospective.

## Context

- Gates the TS 7 backend: `ts7-workspace-model` depends on it; `ts7-read-tools`, `ts7-rename-pipeline`, `ts7-unstable-gaps` and `ts7-version-dispatch` follow. Decision row: `publish-ts7-strategy`.
- High: the server refuses every TS 7 workspace, including this repo's own (devDependency `typescript ^7.0.2`); 19 refusals across 4 sessions pushed agents to grep.
- The spike driver `scripts/ts7-lsp-spike.mjs` is throwaway; lift its framing and lifecycle knowledge, not its code shape. Its defects are tracked in `ts7-spike-driver-defects`.

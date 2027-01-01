# ts7-workspace-model — Map workspace_load / status / close onto a `tsc --lsp` process

**row:** `ts7-workspace-model` · **pri:** `High` · **size:** `M` · **deps:** `ts7-lsp-client`

## Anchors

- `src/worker/context.ts:54-66`
- `src/worker/entry.ts`
- (new) `src/lsp/workspace.ts`
- `src/tools/workspace.ts`
- (new) `test/lsp-workspace.test.ts`

## Acceptance

- [ ] One native `tsc --lsp` process per loaded workspace, owned by the per-workspace worker (or a host-side equivalent chosen here and recorded in the architecture doc); `workspace_close` and a worker crash both end it with the client's bounded close.
- [ ] The didOpen strategy is decided and documented: open the root graph's files up front, or open on demand per request. Project ownership stays with the host's `resolveGraph`; `projects` answers from the host graph, not from LSP.
- [ ] Ancestor-tsconfig loading is guarded or measured. On the `test/fixtures/solution` fixture the spike saw typescript-go also load the worktree root's and the primary checkout's root config (406 files each, 178 MB against 52 MB flat). A test pins that loading a workspace never makes files outside its root graph answerable, or pins the measured bound if it cannot be prevented.
- [ ] `workspace_status` reports the backend kind and the LSP `serverInfo.version`.
- [ ] The `init`/`info`/`projects`/`reload` worker request kinds answer from the LSP-backed state, so `Runtime.load` needs no TS-7-specific branch.

## Evidence

- Spike `ai_docs/design/2026-09-24-ts7-lsp-spike.md:61` (solution-style + references: references work, project scope unbounded; typescript-go has no "load this tsconfig" request) and `:64` (per-workspace process and memory).
- `src/worker/context.ts:56` resolves the workspace's TypeScript inside the worker's `initState`; `src/worker/entry.ts:11` handles `init`. This is where a TS 7 workspace would branch to the LSP state.

## Context

- Depends on `ts7-lsp-client`. Gates `ts7-read-tools` and `ts7-rename-pipeline`. Decision: `docs/adr/0001-typescript-7-support.md`.
- Open question the spike did not isolate: which opened file triggers the ancestor load. Answer it here before choosing the didOpen strategy.

## Notes

- 2026-09-28 (fourth cold-review fix pass): the router this row creates registers no read or rename handlers. `ts7-version-dispatch` registers the groups that `ts7-read-tools` and `ts7-rename-pipeline` build, and `ts7-unstable-gaps` registers its own. Those rows test their handlers directly against the LSP-backed state built here. Like every `src/lsp/` module, the router throws named errors only, including in a duplicate-registration check (the worker's is a bare `Error`, `src/worker/handlers.ts:29`), because `ts7-read-tools` extends the bare-throw guard to `src/lsp/`.

- PR #154 reverted the dormant transport from PR #149 after the native 7.1.1-rc graceful shutdown gate failed on merged main. The transport must be restored and verified before integrating or activating it. Preserve the initialization opt-outs and re-derive compatibility before announcing a public range.

The restored transport dependency must clear before implementing this row. The pinned 7.1.1-rc scratch probe observed valid JSON from the fixed --showConfig --project command on the solution and both leaves. The operator still needs to approve this production invocation and decide whether a hard-dead worker must use a surviving host-owned shutdown client or can meet a separately verified child-exit bound. Normal close and live-worker IPC disconnect still require the client's bounded close. No workspace-model implementation was opened.

2027-01-01 review at 8d3121e. Worker context still calls resolveTypeScript, which rejects TS7. Transport shutdown proof remains a prerequisite. No new process authority.

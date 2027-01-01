# mcp-cancel-falsy-request-id — Honor cancellation for every valid request ID

**row:** `mcp-cancel-falsy-request-id` · **pri:** `Medium` · **size:** `M`

## Anchors

- `package-lock.json`
- `src/host/server.ts`
- `test/mcp-e2e.test.ts`

## Acceptance

- [ ] Cancellation for numeric ID 0 and empty-string ID reaches the request handler signal, just as an ordinary numeric/string ID does.
- [ ] Unknown and finished IDs remain silent; add a regression through the actual SDK notification boundary, with no mutation of installed dependency files.

## Evidence

L1 / pre-existing / P2 / I5. A client cancels an active request whose valid ID is 0 or an empty string -> SDK 1.32.2 returns before aborting its handler signal, so cancellation cannot reach application work.

Source inspected on 2026-12-10 at repository 33712300035ccec4b0f15e3e40d5a9508b4ee0e9: installed SDK dist/esm/types.js:110 permits strings and integers as RequestIdSchema; :228 uses it for cancellation. dist/esm/shared/protocol.js:173-179 uses a falsy requestId guard before looking up the active controller. package-lock.json pins that SDK; server.ts uses its Server dispatch. This is direct source call-path evidence, not a runtime reproduction claim.

Found during cold review of mcp-cancel-ignored. Separate dependency guard mechanism from host/worker cancellation propagation. Fix via an appropriate supported SDK integration or dependency correction; do not patch node_modules. The propagation row does not claim this guard is repaired.

## Notes

2026-12-14: V3 park. Only fix available now is a new ID-rewriting Transport wrapper over all traffic; the client-visible harm is one extra reply and no handler reads extra.signal. Upstream PR 3044 and issue 3043 were OPEN on 2026-12-14. Alternatives: build the wrapper or migrate to SDK v2.

2027-01-01 review at 8d3121e. Operator chose to await SDK PR3044, still open. Installed 1.32.2 rejects falsy IDs at protocol.js:174. npm diff to 1.32.3 lists no protocol.js change. No transport ID remapping.

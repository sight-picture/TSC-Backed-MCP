# mcp-protocol-error-shapes — Return protocol errors for unknown tools and malformed calls

**row:** `mcp-protocol-error-shapes` · **pri:** `Medium` · **size:** `S` · **historical verified claim:** `7e2fcfd984c1ca950e42c757f3e52c1f7d725573` · **verified:** `7283edc00e16f6daeccb5e53a3f2379de8e0e998`

## Anchors

- `src/host/server.ts`
- `test/mcp-e2e.test.ts`

## Acceptance

- [ ] `tools/call` for an unknown name returns JSON-RPC `-32602` whose message names the unknown tool and points at `tools/list` (BP-T-07, BP-A-05).
- [ ] `tools/call` with no `name` or a non-object `arguments` returns `-32602` with a one-line message, not a pretty-printed zod array.
- [ ] Input-validation and business failures keep returning `isError` results (unchanged).

## Classification

L3 / pre-existing / P2 / I6; retained under explicit user recovery authorization. Unknown tools and malformed call envelopes receive misleading failure classification.

## Evidence

- Historical [c7.json](../audits/20261205-0003/raw/c7.json) callUnknown returns isError:true; callNoName and callArgsString return -32603 with a zod issue array. See [08_mcp_bpa.md](../audits/20261205-0003/08_mcp_bpa.md), BP-T-07/BP-A-05.
- Source review at 7283edc: src/host/server.ts:99 returns a tool error for unknown names. Inspected locked SDK 1.32.2 dist/esm/shared/protocol.js:914-918 parses the request before the callback; :426 maps an untyped error to InternalError.

- [Recovery appendix](../audits/20261205-0003/recovery.md) supersedes unsupported historical interpretations. Source and locked SDK inspection occurred on 2026-12-10; no runtime replay was performed. The original verified SHA is retained as a historical claim, not fresh validation.

## Context

Unknown-tool classification belongs to this server. Malformed-envelope classification occurs in SDK parsing before the handler. Determine the supported interception point before implementation; this item does not authorize an SDK-major migration and has no dependency on an absent migration row.

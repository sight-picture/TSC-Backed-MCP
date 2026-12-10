# mcp-stdin-eof-exit — Exit the host on stdin EOF

**row:** `mcp-stdin-eof-exit` · **pri:** `Medium` · **size:** `S` · **historical verified claim:** `7e2fcfd984c1ca950e42c757f3e52c1f7d725573` · **verified:** `7283edc00e16f6daeccb5e53a3f2379de8e0e998`

## Anchors

- `src/host/server.ts`
- `test/mcp-e2e.test.ts`

## Acceptance

- [ ] With a workspace loaded, closing the host stdin ends the host and its worker within 5 s (BP-X-03).
- [ ] A test spawns the real CLI, loads a fixture, ends stdin and asserts exit plus no surviving worker pid.

## Classification

L0 / pre-existing / P2 / I5. Closing client stdin with a loaded workspace can leave the host and worker alive.

## Evidence

- Historical [c7b.json](../audits/20261205-0003/raw/c7b.json) withWorkspace: host and worker still alive after 15 seconds; noWorkspace: host exited in 13 ms. See [08_mcp_bpa.md](../audits/20261205-0003/08_mcp_bpa.md), BP-X-03.
- Source review at 7283edc: src/host/server.ts:116-125 handles SIGINT/SIGTERM only; inspected locked SDK 1.32.2 dist/esm/server/stdio.js:37-38 installs data/error handlers without an end handler.

- [Recovery appendix](../audits/20261205-0003/recovery.md) supersedes unsupported historical interpretations. Source and locked SDK inspection occurred on 2026-12-10; no runtime replay was performed. The original verified SHA is retained as a historical claim, not fresh validation.

## Context

The existing shutdown path at src/host/server.ts:119-122 disposes the runtime and exits. The current locked SDK source preserves the historical missing-EOF mechanism; recovery did not replay the CLI lifecycle at runtime.

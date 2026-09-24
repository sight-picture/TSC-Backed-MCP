# ts7-lsp-backend-spike — Spike a TS 7 backend over `tsc --lsp`

**row:** `ts7-lsp-backend-spike` · **pri:** `Medium` · **size:** `S`

## Anchors

- `ai_docs/design/2026-09-24-ts7-lsp-spike.md`
- `scripts/ts7-lsp-spike.mjs`

## Acceptance

- [ ] A throwaway driver (`scripts/ts7-lsp-spike.mjs`, not wired into the server) launches a workspace's own `node_modules/typescript/bin/tsc --lsp --stdio` (TS 7), opens a real TS 7 project, and exercises `textDocument/references`, `textDocument/rename` (WorkspaceEdit), `textDocument/implementation`, `callHierarchy/incomingCalls`, `workspace/symbol` and pull diagnostics.
- [ ] On a project that compiles under both TS 6.x and TS 7, results are compared against this server's current backend for the same positions; differences are recorded.
- [ ] The write-up (`ai_docs/design/2026-09-24-ts7-lsp-spike.md`) answers: response correctness/completeness; how typescript-go handles solution-style tsconfigs and project references vs this server's project model; how file/line/text addressing maps to LSP positions (UTF-16 `positionEncoding`); which tools need `typescript/unstable/*` (type hierarchy has no LSP provider); per-workspace process/memory cost; and a go / no-go with a sized plan for the backend.

## Evidence

- 2026-09-24 probe of installed `typescript@7.0.2`: the JS compiler API is gone (`.` exports only `lib/version.cjs`); `typescript/unstable/{sync,async}` is checker-level only (no rename/navigateTo/call hierarchy); `tsc --lsp --stdio` answered `initialize` as `typescript-go` 7.0.2 declaring references, rename, implementation, callHierarchy, document/workspace symbols, diagnostics, codeAction, but no typeHierarchyProvider. Full table and recommendation: `ai_docs/items/publish-ts7-strategy.md`. The server refuses TS 7 today (`src/compiler/resolve-typescript.ts`).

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
## Deepener notes (plan 20260924T201124Z_backlog-remediate)

Full stanza fields moved here to keep the plan stanza under the 5120-byte bound. Authoritative for the executor alongside the stanza.

### Diagnosis

Spike, not a defect. The server refuses TS 7 at load: `src/compiler/resolve-typescript.ts:13` sets `MAX_TS_VERSION = '7.0.0'` (exclusive) because `typescript@7.0.2` exports no JS LanguageService API (comment at `:7-12`). The row's two anchors, `scripts/ts7-lsp-spike.mjs` and `ai_docs/design/2026-09-24-ts7-lsp-spike.md`, are deliverables and do not exist yet; that is expected, not a stale anchor. Prior evidence in `ai_docs/items/publish-ts7-strategy.md:26-34` records a successful `tsc --lsp --stdio` `initialize` handshake (serverInfo `typescript-go` 7.0.2, no `typeHierarchyProvider`). Directive #5: the spike re-derives it and does not inherit it. Comparison inputs verified in the primary checkout: the root `node_modules/typescript` is 7.0.2 (devDependency `^7.0.2`); `test/matrix/ts-6.0.3/node_modules/typescript` is 6.0.3 (also 5.6.3 and 5.9.3 trees), each holding a copy of `test/fixtures/flat` (`test/matrix/install.mjs:10,64-74`); `test/fixtures/node_modules/typescript` is 5.9.3. The fixture tsconfigs (`test/fixtures/{flat,oop,imports,libs,solution}/tsconfig*.json`) use only `ES2022`/`ESNext`/`Bundler`/`strict`/`composite`/`paths` with no `baseUrl` and no `node10` resolution, so they are TS 7-safe dual-compile candidates. `test/fixtures/solution` is a solution-style root (`files: []`, references to `tsconfig.app.json` and `tsconfig.node.json`) and answers the project-references question.

### Risks

Offline TS 6.x copy: the worktree has no `node_modules` and `test/matrix/ts-*` is gitignored (`.gitignore:5-6`). Two paths exist. (a) `npm ci` then `npm run matrix:install` in the worktree reinstalls `typescript@6.0.3`/`7.0.2`; this needs network or a warm npm cache (try `--prefer-offline`). (b) With no network, point the driver read-only at the primary checkout's already-installed trees by absolute path (`C:/Code-Repo/TSC-Backed-MCP/test/matrix/ts-6.0.3`, verified 6.0.3, and `C:/Code-Repo/TSC-Backed-MCP/node_modules/typescript/bin/tsc`, verified 7.0.2). Never write into the primary checkout; copy a fixture into the session scratchpad if any probe could create files. The driver MUST accept both paths as args rather than hardcode them. The comparison side needs `npm run build` (`dist/host/cli.js`) in the worktree. `tsc --lsp` is an unstable, fast-moving surface: record the exact `typescript-go` version and capability set in the write-up, and treat method-not-found as a finding, not a driver bug. Windows: spawn `process.execPath` with the tsc script path (no shell); close the child on every exit path so no orphaned Go process is left behind. TS 7 may emit diagnostics or reject options the 6.x backend accepts, even on the fixtures; record these as findings. Fanout: not refactor-shaped (new standalone script + doc, no symbol edits), so `fanoutEstimate: null`. No reference probe was run because there is no rename/signature change to size. No bundle peers.

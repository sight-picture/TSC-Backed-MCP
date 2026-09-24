# publish-plugin-packaging — Package as an npm module and Claude Code plugin

**row:** `publish-plugin-packaging` · **pri:** `Medium` · **size:** `M`

## Anchors

- `package.json`
- `.claude-plugin/plugin.json`
- `.claude-plugin/mcp.json`
- `LICENSE`

## Acceptance

- [ ] `package.json` is publishable: `"private"` removed, a `bin` entry for the CLI, a `files` allow-list limited to `dist/` and docs, a `license` matching a committed `LICENSE` file (Roslyn-Backed-MCP uses MIT), `repository`/`author` set.
- [ ] `.claude-plugin/plugin.json`, `marketplace.json` and `mcp.json` exist, mirroring `C:/Code-Repo/Roslyn-Backed-MCP/.claude-plugin/`, with `mcp.json` launching a version-pinned npm package (e.g. `npx -y <pkg>@<version>`).
- [ ] `npm pack --dry-run` lists only intended files; a packed tarball installs and answers `server_info` over stdio.
- [ ] SECURITY and CONTRIBUTING docs exist (Roslyn-Backed-MCP has both).

## Evidence

- HEAD `532d9cb`: `package.json` has `"private": true`, `"version": "0.1.0"`, `"license": "ISC"`, no `bin`/`files`; no `LICENSE` file and no `.claude-plugin/` directory. Roslyn-Backed-MCP ships `.claude-plugin/{plugin.json,marketplace.json,mcp.json,server.json}`, `LICENSE` (MIT), `SECURITY.md`, `CONTRIBUTING.md`. Operator decision 2026-09-24: publish like Roslyn-Backed-MCP after internal testing.
## Deepener notes (plan 20260924T201124Z_backlog-remediate)

Full stanza fields moved here to keep the plan stanza under the 5120-byte bound. Authoritative for the executor alongside the stanza.

### Diagnosis

The anchors are confirmed at HEAD `243a118`. `package.json:24-26` has `author: ''`, `license: ISC`, `private: true`. It has no `bin`, `files`, `repository` or `prepack`. `LICENSE`, `SECURITY.md`, `CONTRIBUTING.md` and `.claude-plugin/` do not exist. `package-lock.json:7-10` mirrors the root name/version/license (`ISC`). The artifact is already publish-shaped: `src/host/cli.ts:1` carries `#!/usr/bin/env node` (tsc preserves it into `dist/host/cli.js`). `src/host/supervisor.ts:51-52` resolves the worker as `../worker/entry.js` relative to the compiled host, so an installed `dist/` tree forks correctly. TypeScript is a devDependency only, so the runtime deps stay 3 (sdk, diff, zod) and consumers use their own compiler. The gap is metadata and packaging only, with no code defect. The Roslyn reference is `C:/Code-Repo/Roslyn-Backed-MCP/.claude-plugin/{plugin.json,marketplace.json,mcp.json}`: plugin `roslyn-mcp`, marketplace `roslyn-mcp-marketplace`, and mcp.json launches a version-pinned package (`Darylmcd.RoslynMcp@4.2.1`). Its LICENSE is MIT, `Copyright (c) 2026 darylmcd`.

### Risks

Naming (reversible until the first `npm publish`): npm `tsc-backed-mcp` (kept, so there is no rename ripple), plugin `tsc-mcp`, marketplace `tsc-mcp-marketplace`, and mcp.json server key `typescript`. These mirror Roslyn's `roslyn-mcp`/`roslyn-mcp-marketplace`, where the package id (`Darylmcd.RoslynMcp`) also differs from the plugin name. Operator call. On 2026-09-24, `npm view` returned 404 for `tsc-backed-mcp`, `tsc-mcp` and `@darylmcd/tsc-mcp`, so all are unclaimed. Name probe: rg for `tsc-backed-mcp` outside ai_docs/fixtures hit 7 files (package.json, package-lock.json, README.md, `src/host/cli.ts:6`, `src/tools/server-info.ts:3`, `test/mcp-e2e.test.ts:90`, `test/server-info.test.ts:7`). Keeping the npm name avoids touching any of them. A scoped rename would ripple into the lockfile only, because SERVER_NAME is the MCP server id and stays. Windows: Claude Code warns that stdio `npx` needs a `cmd /c` wrapper on Windows (Roslyn's `dnx` is a real exe). The executor must check that the plugin server starts on this Windows host and record the result. Do not switch to `cmd /c` (it breaks POSIX) without an operator call. Engines: consumers need Node >=24 (`package.json:8`), so state it in the SECURITY/CONTRIBUTING supported-versions text. `TS_MCP_READONLY: 1` in mcp.json is a product default (writers hidden) and is operator-reversible. `prepare` (`scripts/install-hooks.mjs`) is not in `files`. It does not run for registry-tarball installs, but git-dep installs are unaffected. README is intentionally NOT edited: `readme-over-private-warn-budget` records ~70 tokens of headroom, so the npx install snippet belongs to that row or to `publish-release-tooling`. Out of scope, deferred to `publish-release-tooling`: `server.json` (MCP registry) and `package-allowlist.txt` (plugin-cache allowlist). Bad code (Directive #3): `SERVER_VERSION` is hardcoded at `src/tools/server-info.ts:4`, a second source of the package version. The new lockstep test guards drift. Deriving it from package.json at runtime belongs to `publish-release-tooling`. `AGENTS.md:56` says no remote, not published, but origin `github.com/darylmcd/TSC-Backed-MCP` exists. That is stale, owned by `publish-contract-care-switch`. No bundle peers. No anchors stale. The fanout is the defining-file set (6), which matches productionFilesTouched.

### Validation

`npx tsc --noEmit -p tsconfig.json`; `npx vitest run test/packaging.test.ts test/structural test/registration.test.ts`; then `npm run typecheck && npm test` (ci_equivalent). Run `npm pack --dry-run` and confirm it lists only `dist/**`, README.md, LICENSE and package.json. Tarball smoke test in a scratchpad dir: `npm pack --pack-destination <scratch>`, then `npm init -y` and `npm install <scratch>/tsc-backed-mcp-0.1.0.tgz`. Drive `node_modules/.bin/tsc-backed-mcp` over stdio with an MCP client (SDK `StdioClientTransport`): `server_info` must return `{name: tsc-backed-mcp, version: 0.1.0, protocol: stdio}`. Also run `workspace_load` against `test/fixtures` to prove the worker forks from the installed tree. If the CLI is present, run `claude plugin validate <repo>`. NEVER run `npm publish` or push a tag.

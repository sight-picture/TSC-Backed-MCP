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

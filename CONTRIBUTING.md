# Contributing to TSC-Backed MCP Server

Thank you for your interest in contributing. This guide covers the essentials; [`AGENTS.md`](AGENTS.md) is the canonical reference for the dev loop, architecture and validation gates.

## Prerequisites

- [Node.js](https://nodejs.org/) 24 or later (`engines.node` in [`package.json`](package.json); the test suite refuses older versions)
- Git
- Network access on the first test run (the suite installs the fixture and version-matrix TypeScript trees)

## Build and Test

```bash
npm install
npm run build
npm run typecheck
npm test
```

`npm run build` empties `dist/` first, then compiles with the repository's own TypeScript. `npm test` builds `dist/` itself, forks real worker processes and installs the per-version TypeScript trees under `test/matrix/` on first run. The documented pre-PR gate is `npm run typecheck && npm test`.

## Branch Workflow

- Create a feature branch from `main`.
- Keep commits focused and well-described.
- Ensure CI passes before requesting review.

## Pull Request Expectations

- All existing tests must pass.
- New features and bug fixes should include test coverage.
- Add an entry under `## [Unreleased]` in [`CHANGELOG.md`](CHANGELOG.md) for any user-visible change.
- Follow the existing code style and patterns.

## Coding Conventions

- TypeScript `strict` mode, ES modules (`"type": "module"`).
- Follow the existing layering (full map in [`ai_docs/architecture.md`](ai_docs/architecture.md) § Layer rules):
  - `src/core/` — pure logic, no compiler import.
  - `src/compiler/` — the adapter over the workspace's own `typescript`.
  - `src/worker/` — one forked process per workspace.
  - `src/host/` — the MCP server, supervisor and the sole file writer.
  - `src/tools/` — one descriptor per tool, listed in `catalog.ts`.
- The structural guards under `test/structural/` enforce the sole-writer rule, no numeric `SyntaxKind` and the tool-descriptor shape: `npx vitest run test/structural test/registration.test.ts`.

## Building And Running From Source

```bash
npm run build
node dist/host/cli.js
```

The server speaks MCP over stdio and waits silently on stdin for frames. To use a source build from an MCP client, point the client at that command. Set `TS_MCP_READONLY=1` to hide the writer tools.

## Reporting Issues

Open an issue on GitHub. Include:

- Steps to reproduce
- Expected vs actual behavior
- Node.js version, the workspace's TypeScript version, and OS

Security issues: see [SECURITY.md](SECURITY.md) for the private-disclosure path.

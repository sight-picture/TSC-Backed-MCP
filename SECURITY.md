# Security Policy

## Supported Versions

| Version | Supported |
|---------|-----------|
| 0.1.x   | Yes       |
| < 0.1   | No        |

The server requires Node.js 24 or later (`engines.node` in `package.json`). Older Node versions are not supported.

## Reporting a Vulnerability

If you discover a security vulnerability in this project, please report it responsibly.

**Do not open a public GitHub issue for security vulnerabilities.**

Instead, please use one of the following channels:

1. **GitHub Security Advisories** (preferred): Use the [Report a vulnerability](https://github.com/sight-picture/TSC-Backed-MCP/security/advisories/new) feature on this repository.
2. **Email**: Contact the maintainer directly via the email associated with the GitHub account [@darylmcd](https://github.com/darylmcd).

### What to include

- A description of the vulnerability and its potential impact.
- Steps to reproduce the issue or a proof-of-concept.
- The version(s) affected.
- Any suggested fix or mitigation, if known.

### Response timeline

- **Acknowledgement**: Within 3 business days of receipt.
- **Initial assessment**: Within 7 business days.
- **Fix or mitigation**: Depends on severity; critical issues are prioritized for immediate patch releases.

## Known Security Considerations

### Workspace TypeScript Execution

`workspace_load` loads the `typescript` package that the workspace itself resolves (from its own `node_modules`) into a forked worker process. That package's code runs with the server's privileges. **Only load workspaces from trusted sources.** For untrusted code analysis, run the server in an isolated environment (container, VM, or sandbox).

### Writes and Read-Only Mode

The only tools that modify files are `rename_apply`, `apply_with_verify`, `revert_last_apply` and `revert_apply_by_sequence`. Set `TS_MCP_READONLY=1` to hide them from `tools/list` and make every write path refuse; the bundled Claude Code plugin config sets it by default. Any value other than `0`/`false`/`no`/`off` enables read-only mode (fail closed).

### Path Scope

Rename edits must stay inside the loaded workspace's root directory. Read tools are not confined to the root: a file outside it (for example a library `.d.ts`) is still answered and flagged as external. Path checks are defense in depth and do not replace trust in the workspace content itself.

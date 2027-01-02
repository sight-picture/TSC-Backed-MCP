# ADR 0009 — Display workspace failures relative to the root

**Status** Accepted for the next minor release.

## Context

For the same broken config, `workspace_load` and `workspace_status` returned an absolute path while reads such as `find_references` displayed a workspace-relative path. Clients comparing failures across tools had to reconcile the two spellings.

## Decision

Format `failed[].project` in both workspace tools using the same containment and display rules as `find_references`. Use forward slashes and shorten contained paths relative to `rootDir`. Keep external paths absolute, including a link inside the workspace that resolves outside it.

Only the MCP response changes. The runtime and worker keep absolute paths. Failure order, codes, messages and `projects[].path` stay unchanged.

## Migration

For a workspace rooted at `D:/app`, expect `config/tsconfig.json` where older versions returned `D:/app/config/tsconfig.json`. Resolve relative paths against the response’s `rootDir` before opening a file. Use absolute paths such as `D:/shared/tsconfig.json` directly. Linked paths can share a display name. For distinct graph addresses, follow [ADR 0008](0008-graph-address-identity.md).

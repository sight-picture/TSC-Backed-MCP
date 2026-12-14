# ADR 0004 — Public error code identities

**Status** Accepted by operator decision

## Context

A tool failure reaches the client as `<ErrorName>: <message> [<Code>]`, and clients branch on the class name and code. A version outside the supported TypeScript range and a `typescript` that cannot be resolved both reported `TsResolution`. Only the second can be repaired by installing dependencies and retrying, so agents kept retrying refused workspaces and rediscovering the refusal.

## Decision

A failure that calls for a different client action gets its own error class name and code. The map in `src/core/error-codes.ts` is the single list of worker error codes.

| Code | Class name | Meaning | Client action |
|---|---|---|---|
| `TsUnsupportedVersion` | `TsUnsupportedVersionError` | The workspace's `typescript` is outside the supported range | Use `tsc --noEmit` and text search; do not retry |
| `TsResolution` | `TsResolutionError` | `typescript` cannot be resolved, or lacks a required API | Repair the project's install, then retry `workspace_load` |

## Public compatibility and migration

Deliver in the next minor release; this change does not itself bump the package version. A version refusal changes from `TsResolutionError` / `TsResolution` to `TsUnsupportedVersionError` / `TsUnsupportedVersion`. Clients that match `TsResolution` to detect a refused version must match `TsUnsupportedVersion`. The message still begins with `typescript supported range is >=<min> <<max>; found <version>` (after the workspace id). Tool names, schemas and `tools/list` are unchanged.

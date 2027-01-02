# ADR 0004 — Public error code identities

**Status** Accepted by operator decision

## Context

A tool failure reaches the client as `<ErrorName>: <message> [<Code>]`, and clients branch on the class name and code. A version outside the supported TypeScript range and a `typescript` that cannot be resolved both reported `TsResolution`. Only the second can be repaired by installing dependencies and retrying, so agents kept retrying refused workspaces and rediscovering the refusal.

Other failures had no identity to branch on: errors thrown by the host reached the client without a code, and several worker failures were a bare `Error` or an unmapped class reported as `[Unknown]`.

## Decision

A failure that calls for a different client action gets its own error class name and code. The map in `src/core/error-codes.ts` is the single list of those codes, for host-thrown and worker-thrown errors alike; an error whose class is in the map renders its `[Code]` wherever it was thrown. Workspace-resolution codes stay on their classes in `src/core/workspace-registry.ts`.

| Code | Class name | Meaning | Client action |
|---|---|---|---|
| `TsUnsupportedVersion` | `TsUnsupportedVersionError` | The workspace's `typescript` is outside the supported range | Use `tsc --noEmit` and text search; do not retry |
| `TsResolution` | `TsResolutionError` | `typescript` cannot be resolved, or lacks a required API | Repair the project's install, then retry `workspace_load` |
| `EmptyGraph` | `EmptyGraphError` | The tsconfig and its references list no source file | Load a tsconfig that includes files |
| `NothingToRevert` | `NothingToRevertError` | No applied edit is left to revert | Do not retry |
| `UnknownApplySequence` | `UnknownApplySequenceError` | No applied edit has the requested sequence | Use a sequence an apply returned that has not been reverted |
| `WorkerNotRunning` | `WorkerNotRunningError` | No live, initialised worker can serve the request | Call `workspace_load` again |
| `WorkerCrash` | `WorkerCrashError` | The worker exited during a request | Check workspace state and reload before continuing |
| `InvalidWorkerHeapLimit` | `InvalidWorkerHeapLimitError` | The worker heap setting is invalid | Correct `TS_MCP_WORKER_MAX_OLD_SPACE_MB` and restart the server |
| `WorkspaceLoad` | `WorkspaceLoadError` | The host rejected the config path or file | Supply an absolute path to a readable config |
| `UnknownEditId` | `UnknownEditIdError` | The workspace has no staged preview for that ID | Check whether the edit was already applied before previewing again |
| `PreconditionDrift` | `PreconditionDriftError` | A file changed or became unreadable after preview | Check the files and preview again |
| `PartialWrite` | `PartialWriteError` | Apply failed during writing | Check the restoration report and recover any unrestored files |
| `RevertConflict` | `RevertConflictError` | The requested undo conflicts with current files | Check intervening edits and undo newer changes first where applicable |
| `RevertFailed` | `RevertFailedError` | Undo failed during writing | Inspect any files that could not be restored before using the retained record |
| `UnsupportedEncoding` | `UnsupportedEncodingError` | A file uses an unsupported encoding | Save as UTF-8 and preview again |
| `PathEscape` | `PathEscapeError`, `RenameOutsideRootError` | The host cannot confirm containment of the requested paths | Check path resolution and choose a workspace containing all targets |
| `WorkspaceRootResolution` | `WorkspaceRootResolutionError` | The containment check could not resolve the workspace root itself | Restore access to the root or reload from a valid location |
| `OverlappingChange` | `OverlappingChangeError`, `ConflictingRenameLocationsError` | Two text changes collide | Do not apply; report the rename |
| `InvalidChange` | `InvalidChangeError` | A text change does not fit its file | Preview again |

## Public compatibility and migration

When root resolution fails and the error reaches the client directly, match `WorkspaceRootResolutionError` and `[WorkspaceRootResolution]` in place of a bare host `Error` or worker `Error` with `[Unknown]`. The message still identifies the root and failure reason. Keep this failure separate from `PathEscape` because callers may classify escaped targets as external files. Apply and revert still report unreadable precondition files as drift and unreadable undo targets as conflicts when root resolution fails during those reads.

The eleven classes from `WorkerCrashError` through `RenameOutsideRootError` above keep their names and messages. Host failures gain the listed suffix. Where a mapped failure crosses worker IPC, its code replaces `Unknown`. Both containment refusals share `PathEscape` because they require the same recovery. The class name still distinguishes the rename refusal.

Deliver in the next minor release; this change does not itself bump the package version. A version refusal changes from `TsResolutionError` / `TsResolution` to `TsUnsupportedVersionError` / `TsUnsupportedVersion`. Clients that match `TsResolution` to detect a refused version must match `TsUnsupportedVersion`. The message still begins with `typescript supported range is >=<min> <<max>; found <version>` (after the workspace id). Tool names, schemas and `tools/list` are unchanged.

The other identities change as follows; message text is unchanged.

| Failure | Before | After |
|---|---|---|
| Empty project graph | `EmptyGraphError … [Unknown]` | `EmptyGraphError … [EmptyGraph]` |
| Revert with no history | `Error: …` | `NothingToRevertError: … [NothingToRevert]` |
| Revert of an unknown sequence | `Error: …` | `UnknownApplySequenceError: … [UnknownApplySequence]` |
| Worker not loaded, not running or unreachable | `Error: …` | `WorkerNotRunningError: … [WorkerNotRunning]` |
| Request before worker `init` | `Error: … [Unknown]` | `WorkerNotRunningError: … [WorkerNotRunning]` |
| Conflicting rename locations | `Error: … [Unknown]` | `ConflictingRenameLocationsError: … [OverlappingChange]` |
| Invalid text change | `Error: …` | `InvalidChangeError: … [InvalidChange]` |
| Invalid `TS_MCP_MAX_MATERIALIZED_PROJECTS` | `Error: … [Unknown]` | `InvalidArgumentError: … [InvalidArgument]` |

A host-thrown error of an already mapped class (`InvalidArgumentError`, `OverlappingChangeError`) keeps its class name and now ends with its `[Code]`. Clients that compare a whole error string must allow for the suffix.

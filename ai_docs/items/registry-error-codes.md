# registry-error-codes — Give workspace-registry errors tool-layer codes

**row:** `registry-error-codes` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/core/workspace-registry.ts`
- `test/workspace-registry.test.ts`

## Acceptance

- [ ] `WorkspaceIdRequiredError` and `AmbiguousWorkspaceError` each carry a stable machine-readable `code` the tool layer can branch on, alongside the existing `name`
- [ ] A regression test asserts each error's `code`, and at least one tool-layer consumer branches on it rather than on message text

## Evidence

- `WorkspaceIdRequiredError` (`src/core/workspace-registry.ts:8`) and `AmbiguousWorkspaceError` (`src/core/workspace-registry.ts:15`) are plain `Error` subclasses with no `code` property, so callers can only match on message text. Split from `graph-and-ownership-hardening` (whole-branch review 2026-09-21).
Field test 2026-09-24: an unknown or closed workspaceId answers 'Error: Unknown workspaceId: ws_999' (workspace-registry.ts:50) — plain Error, no [code] tag and no list of loaded ids, unlike AmbiguousWorkspaceError which lists candidates.
MCP surface audit 2026-09-24: also "No workspace is loaded; call workspace_load first." (workspace-registry.ts:55) is a bare Error with no code. Host edit-store/runtime errors are split to host-error-codes.

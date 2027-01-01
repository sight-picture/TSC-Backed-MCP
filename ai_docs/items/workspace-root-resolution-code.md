# workspace-root-resolution-code — Identify vanished workspace roots

**row:** `workspace-root-resolution-code` · **pri:** `Low` · **size:** `M` · **verified:** `8d3121e730e8443882a6c916fdc5c714ac020e48` · **deps:** `uncoded-host-errors`

## Anchors

- `src/core/paths.ts`
- `src/core/error-codes.ts`
- `test/paths.test.ts`

## Acceptance

- [ ] Missing workspace root throws WorkspaceRootResolutionError with code WorkspaceRootResolution and the original message. Keep it distinct from path escape. Preserve containment, drift and conflict handling. Cover missing root and document migration.

## Evidence

L2 / pre-existing / P2 / I5. At 8d3121e, src/core/paths.ts:178 throws a plain Error when resolving the workspace root fails. The shared name map cannot distinguish that from unrelated unknown failures. Split from uncoded-host-errors because this requires a distinct throw-site identity.

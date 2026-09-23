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

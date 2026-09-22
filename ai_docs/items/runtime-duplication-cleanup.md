# runtime-duplication-cleanup — Extract two shared helpers in Runtime to remove near-duplicated logic

**row:** `runtime-duplication-cleanup` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/host/runtime.ts`

## Acceptance

- [ ] A single private helper (e.g. `#isOutsideRoot(file, root)`) implements the `assertWithinRoot`/`PathEscapeError`-catch pattern once; `renamePreview`'s outside-files filter and `#flagExternal`'s `isExternal` closure both call it
- [ ] A single private helper (e.g. `#teardown(id)`) performs the `kill`/`registry.remove`/`#stores.delete`/`#ios.delete` sequence once; `close()` and `load()`'s projects-failure catch both call it
- [ ] No behavior change; existing tests still pass

## Evidence

- Two independent cold `implementation-reviewer` low-severity findings on this same file across two different initiatives in the same plan: (1) PR #9 (`read-path-containment`) — the `try/assertWithinRoot/catch(PathEscapeError)->true` shape is byte-for-byte duplicated between the pre-existing `renamePreview` filter (`runtime.ts:150-158`) and the new `#flagExternal.isExternal` closure (`runtime.ts:124-133`); (2) PR #15 (`load-cleanup-on-projects-failure`) — the new catch block's cleanup (`runtime.ts:99-104`) is a verbatim copy of `close()`'s teardown sequence (`runtime.ts:125-128`). Folded into one row per doc-audit's low-cosmetic consolidation rule (one row per file, not one per finding). — backlog-remediate plan 20260922T115026Z closeout

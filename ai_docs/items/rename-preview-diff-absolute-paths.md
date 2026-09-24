# rename-preview-diff-absolute-paths — rename-preview-diff-absolute-paths

**row:** `rename-preview-diff-absolute-paths` · **pri:** `Medium` · **size:** `M`

## Anchors

- `src/compiler/edits.ts`
- `src/tools/rename.ts`

## Acceptance

- [ ] The diff returned by rename_preview names files workspace-relative, without changing what rename_apply writes.
- [ ] A test asserts no absolute root appears in the diff.

## Evidence

- Code review of S1 Task 9: `summarizePreview` relativizes `files` only; the diff text is passed through from `compiler/edits.ts`. — cold code review of S1 Tasks 1-22 (2026-09-23).
Field test 2026-09-24: each file costs 3 absolute copies of its path in the diff header (Index/---/+++): ~330 B/file under a long root; a 13-file preview used ~4 KB of headers. Apply/revert files[] absolute too: filed separately as writer-results-agent-shape.

# rename-preview-diff-absolute-paths — rename-preview-diff-absolute-paths

**row:** `rename-preview-diff-absolute-paths` · **pri:** `Medium` · **size:** `M`

# rename-preview-diff-absolute-paths — Relativize rename_preview diff headers

## Anchors

- `src/compiler/edits.ts`
- `src/tools/rename.ts`

## Acceptance

- [ ] The diff returned by rename_preview names files workspace-relative, without changing what rename_apply writes.
- [ ] A test asserts no absolute root appears in the diff.

## Evidence

- Code review of S1 Task 9: `summarizePreview` relativizes `files` only; the diff text is passed through from `compiler/edits.ts`. — cold code review of S1 Tasks 1-22 (2026-09-23).

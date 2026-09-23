# rename-preview-unreadable-masking — Stop masking an unreadable file as empty text in rename_preview

**row:** `rename-preview-unreadable-masking` · **pri:** `Medium` · **size:** `S`

## Anchors

- `src/worker/handlers.ts`

## Acceptance

- [ ] `buildRenamePreview`'s text reader distinguishes an unreadable file from an empty one instead of splicing against `''`
- [ ] A `rename_preview` whose affected file cannot be read reports a cannot-read error rather than emitting edits computed against fabricated empty text

## Evidence

- `src/worker/handlers.ts:258` passes `(p) => ts.sys.readFile(p) ?? ''` into `buildRenamePreview` — the same masking shape just removed from `checkedPosition` by `position-check-cost`, one call down, plus its own per-file synchronous disk read of text the compiler already holds. Deliberately left out of that initiative's scope because changing it alters `buildRenamePreview`'s failure mode, an unprobed blast radius across `src/compiler/edits.ts` and the rename/apply tests. — plan-deepener and implementation-reviewer on PR #34, backlog-remediate run 20260923T032216Z

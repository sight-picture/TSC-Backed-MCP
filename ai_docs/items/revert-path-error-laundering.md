# revert-path-error-laundering — Stop #revert laundering PathEscapeError into a conflict

**row:** `revert-path-error-laundering` · **pri:** `Medium` · **size:** `S`

## Anchors

- `src/host/edit-store.ts`
- `test/file-writer.test.ts`

## Acceptance

- [ ] `#revert`'s read `catch` rethrows `PathEscapeError` ahead of the conflict push, matching the commit path's guard, so a containment refusal never surfaces as a retryable `RevertConflictError`
- [ ] A regression test covers the revert-path `UnsupportedEncodingError` rethrow (commit an edit, rewrite the target as UTF-16LE-with-BOM, assert `revertLast` throws `UnsupportedEncodingError` and not `RevertConflictError`)

## Evidence

- The two sibling catches disagree at HEAD. Commit path (`src/host/edit-store.ts:204-206`) rethrows both: `if (err instanceof PathEscapeError) throw err;` then `if (err instanceof UnsupportedEncodingError) throw err;`. Revert path (`src/host/edit-store.ts:321-325`) rethrows only the second: `if (err instanceof UnsupportedEncodingError) throw err;` followed by `conflicted.push(f.fileName);`, so `PathEscapeError` still falls through into `conflicted` and is reported as a content conflict. The `utf16-source-text` diff edited this exact catch (`catch {` -> `catch (err) {`) and closed only one of the two laundering cases. The new revert-path rethrow it did add has no covering test — the only end-to-end encoding case drives `commit`. — implementation-reviewer on PR #32, backlog-remediate run 20260923T032216Z

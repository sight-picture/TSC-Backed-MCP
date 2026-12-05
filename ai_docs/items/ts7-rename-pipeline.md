# ts7-rename-pipeline — Feed `textDocument/rename` into the existing preview/apply/undo pipeline

**row:** `ts7-rename-pipeline` · **pri:** `High` · **size:** `S` · **deps:** `ts7-workspace-model`

## Anchors

- (new) `src/lsp/handlers/rename.ts`
- (new) `test/lsp-rename.test.ts`

## Acceptance

- [ ] `rename_preview` on a TS 7 workspace uses `textDocument/prepareRename` (`renameProvider.prepareProvider: true`) then `textDocument/rename`, and converts the `WorkspaceEdit` into the same `EditPreview` the LanguageService backend produces, so `rename_apply`, `apply_with_verify`, `revert_last_apply` / `revert_apply_by_sequence` and the diagnostics delta work unchanged.
- [ ] A `WorkspaceEdit` carrying `documentChanges` resource operations (create/rename/delete file) is refused with a coded error, never applied partially.
- [ ] Edits outside the workspace root are refused by the same containment rule the current backend enforces.
- [ ] Tests: preview then apply then revert on a TS 7 fixture; per-file edit counts match the LanguageService backend on the spike's probe positions; a resource-operation edit is refused.

## Evidence

- Spike `ai_docs/design/2026-09-24-ts7-lsp-spike.md:49` (rename: identical per-file edit counts 9/9; the edit arrives as `changes`, no resource operations) and `:72` (the host EditPreview pipeline is backend-agnostic).

## Context

- Depends on `ts7-workspace-model`. `ts7-version-dispatch` waits on it. Decision: `docs/adr/0001-typescript-7-support.md`.

## Notes

- 2026-09-28 (fourth cold-review fix pass): `ts7-version-dispatch` registers this row's handler group in the router. Until then the tests drive the handler and the host pipeline directly. `src/lsp/handlers/rename.ts` throws named errors only, because `ts7-read-tools` extends the bare-throw guard to `src/lsp/`.

# surface-param-descriptions — Describe the 5 bare tool params and guard it

**row:** `surface-param-descriptions` · **pri:** `Low` · **size:** `M`

## Anchors

- `src/tools/schema.ts`
- `src/tools/workspace.ts`
- `src/tools/rename.ts`
- `src/tools/revert.ts`
- `test/structural/read-surface.test.ts`

## Acceptance

- [ ] `workspace_close.workspaceId`, `rename_apply.editId`, `apply_with_verify.editId`, `revert_apply_by_sequence.workspaceId` and `revert_apply_by_sequence.sequence` carry descriptions, built from shared field fragments in `src/tools/schema.ts` (reuse `writerWorkspaceIdField`; add one shared `editId` field), not new per-tool prose.
- [ ] A structural test fails when any tool input property (on the wire) has no `description`.
- [ ] The comment at `src/tools/revert.ts:4` no longer claims undo lives only in process memory (undo state is persisted by the host undo store).
- [ ] tools/list stays at or under `TOOLS_LIST_BYTES_CEILING`; the ceiling is raised only by the measured cost of the new descriptions, recorded in the test comment.

## Evidence

- HEAD `9617b31`: `src/tools/workspace.ts:38` `workspaceId: z.string()`; `src/tools/rename.ts:134,146` `editId: z.string()`; `src/tools/revert.ts:20` `{ workspaceId: z.string(), sequence: z.number().int().min(1) }` — no descriptions. `src/tools/revert.ts:4` says "Undo lives in process memory for the session". MCP surface audit 2026-09-24 (`ai_docs/audits/20260924-0812/report.md`).

## Context

Split from `surface-copy-gaps` (its bullets 2-4) by backlog-remediate 20260924; the initialize-instructions half is `server-initialize-instructions`.

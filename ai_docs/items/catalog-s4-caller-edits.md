# catalog-s4-caller-edits — BLOCKED: operator contract approval pending

**row:** `catalog-s4-caller-edits` · **pri:** `Medium` · **size:** `L` · **verified:** `2e6d392a3971c034d2baa899d2e875d742629f5f` · **deps:** `catalog-s4-operation-transaction`

## Anchors

- ai_docs/plans/2026-12-16-s4-file-operations.md
- ai_docs/design/2026-09-21-tsc-mcp-design.md
- src/tools/catalog.ts
- src/core/types.ts
- src/host/edit-store.ts
- src/host/file-writer.ts
- src/host/undo-store.ts

## Acceptance

- text_edit/multi_file_edit pairs share caller splice escape hatch; exact multi-file edits or clean refusal with overlap/drift/encoding/path guards. Parent:242–246; core/splice.ts Include opt-in layer-5 preview/apply/revert of every exposed operation in a disposable real-repo worktree; reject affected dependency-graft paths, prove exact edited tree/diagnostics policy, restore hashes and verify primary HEAD/status/worktree list plus dependency survival. Run alone; never in CI or parallel gates.

## Evidence

At d9e7dec7e7c926fb67bbf750bda553ae353f7ce1, src/tools/catalog.ts:22–47 registers the existing 24 descriptors; the proposed mechanisms are absent. Parent/S1 catalog and source seams substantiate this feature proposal, not a current failing-test claim.

## Context

text_edit/multi_file_edit pairs share caller splice escape hatch; exact multi-file edits or clean refusal with overlap/drift/encoding/path guards. Parent:242–246; core/splice.ts

Reach L0; origin pre-existing omission; impact P1 against catalog objective; proposed Medium feature priority. Public/API/tools-list/dependency/undo decisions remain unapproved. Dependencies: catalog-s4-operation-transaction. Re-derive provisional L scope and distinct mechanisms before cold implementation planning. New public contracts need operator approval. S3 action output requiring file operations also depends on catalog-s4-operation-transaction before shipment; no silent truncation.

| Field | Content |
|---|---|
| Route | direct |
| Diagnosis | `src/host/file-writer.ts:50-56` `FileWriter.write()` calls `writeFileSync(safe, ...)` directly against the target path. `writeFileSync` truncates the target before writing the new content, so a write that fails partway (disk full, permission revoked mid-write) leaves the file empty. `EditStore.commit()` (`src/host/edit-store.ts:162-194`) then attempts to restore the pre-edit content through the same `write()`, which can itself fail the same way — the doubly-failed case the row cites. |
| Approach | Acceptance bullets from `ai_docs/items/file-writer-atomic-writes.md`: (1) a write that fails mid-way leaves the original file byte-identical; (2) BOM handling, CRLF preservation and read-only refusal behave as before; (3) the doubly-failed revert case can no longer occur. Implementation: in `write()`, write the (possibly BOM-prefixed) content to a temp file created in the same directory as the target (so the later rename is same-filesystem and therefore atomic on POSIX and Windows via `renameSync`), then `renameSync(tmp, safe)`. On a write failure to the temp file, delete the temp file (best-effort) and rethrow before ever touching the target — the target is never opened for writing at all, so it cannot be truncated. Keep `isReadOnly()`/`assertWithinRoot()`/`#bomSeen` bookkeeping exactly as today. |
| Scope | Production (1): `src/host/file-writer.ts`. Test (1): `test/file-writer.test.ts` (extend with: a write whose temp-file write throws leaves the target byte-identical; a successful write still round-trips BOM/CRLF/content exactly as before; read-only still refuses before any temp file is created). |
| Tool policy | edit-only |
| Estimated context cost | 30000 |
| Risks | The temp file name must not collide with a concurrent write to the same file within one workspace (single `EditStore`/`FileWriter` per workspace, calls are not interleaved today, so a `<target>.tmp-<random>` suffix is sufficient — no need for a lock). Must confirm `renameSync` across the temp and target (same directory) is atomic on the project's supported OS set (Windows NTFS: yes, same-volume rename is atomic). No production caller signature changes (Rule 5b not triggered). |
| Validation | `npm run typecheck`; `npx vitest run test/file-writer.test.ts`; full `npx vitest run` before landing. |
| Performance review | N/A — correctness fix, no hot-path changes. |
| CHANGELOG category | Fixed |
| CHANGELOG entry (draft) | Fixed: `FileWriter` writes are now atomic (temp file + rename), so a failed write can no longer truncate the target file. |
| Backlog sync | Close rows: [file-writer-atomic-writes]. |

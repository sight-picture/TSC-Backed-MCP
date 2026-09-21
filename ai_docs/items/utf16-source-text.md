# utf16-source-text — Decide UTF-16 source support

**row:** `utf16-source-text` · **pri:** `Low` · **size:** `M`

## Anchors

- `src/core/source-text.ts`
- `src/host/file-writer.ts`
- `test/file-writer.test.ts`

## Acceptance

- [ ] Either UTF-16 files round-trip correctly or read/write refuse them with a clear error, and the comment states the truth

## Evidence

- Found in the re-review of the BOM fix. — whole-branch review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.

# file-writer-atomic-writes — Make FileWriter writes atomic

**row:** `file-writer-atomic-writes` · **pri:** `High` · **size:** `S`

## Anchors

- `src/host/file-writer.ts`
- `test/file-writer.test.ts`

## Acceptance

- [ ] A write that fails mid-way leaves the original file byte-identical
- [ ] BOM handling, CRLF preservation and read-only refusal behave as before
- [ ] The doubly-failed revert case (file left empty, undo record unrecoverable) can no longer occur

## Evidence

- writeFileSync truncates before writing: a failing write leaves the file empty, and a doubly-failed revert then leaves an undo record that can never succeed (parked in the Task 11 review). — whole-branch review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.

## Context

Root-cause fix for the truncation class; EditStore only mitigates it by restoring from memory.

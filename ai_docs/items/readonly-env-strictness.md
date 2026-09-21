# readonly-env-strictness — Fail closed on TS_MCP_READONLY values

**row:** `readonly-env-strictness` · **pri:** `Low` · **size:** `M`

## Anchors

- `src/host/file-writer.ts`
- `src/tools/catalog.ts`
- `test/registration.test.ts`

## Acceptance

- [ ] One shared predicate decides read-only for the catalog, apply.ts and FileWriter
- [ ] Any non-empty value other than 0/false/no/off enables read-only

## Evidence

- isReadOnly() and listTools() each compare against the literal 1. — whole-branch review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.

## Context

Two copies of one safety predicate can drift; a safety flag should fail closed.

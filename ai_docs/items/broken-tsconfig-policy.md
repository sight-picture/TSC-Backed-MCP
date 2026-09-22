# broken-tsconfig-policy — Attribute and unify broken-tsconfig behaviour

**row:** `broken-tsconfig-policy` · **pri:** `Low` · **size:** `M`

## Anchors

- `src/compiler/project.ts`
- `src/worker/handlers.ts`
- `test/project.test.ts`

## Acceptance

- [ ] The error names the tsconfig path and says the config is invalid
- [ ] One documented policy for every read; workspace_status refreshes fileCount

## Evidence

- Reproduced by the re-reviewer; the workspace recovers as soon as the file is repaired. — inline-fix re-review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.

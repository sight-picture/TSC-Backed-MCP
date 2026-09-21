# position-check-cost — Stop re-reading the file for every position check

**row:** `position-check-cost` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/worker/handlers.ts`
- `test/read-tools.test.ts`

## Acceptance

- [ ] Length comes from the LanguageService snapshot; an unreadable file gives a "cannot read" error

## Evidence

- Reviewer finding. — inline-phase review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.

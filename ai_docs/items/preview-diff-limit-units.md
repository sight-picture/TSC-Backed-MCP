# preview-diff-limit-units — Make diffLimit and diffBytes comparable and surrogate-safe

**row:** `preview-diff-limit-units` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/tools/rename.ts`
- `test/mcp-e2e.test.ts`

## Acceptance

- [ ] Both numbers use one unit; a truncated diff never ends in half a surrogate pair

## Evidence

- Reviewer finding. — inline-fix re-review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.

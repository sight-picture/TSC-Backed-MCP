# rename-same-name-noop — Refuse a rename to the same name

**row:** `rename-same-name-noop` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/compiler/edits.ts`
- `test/rename.test.ts`

## Acceptance

- [ ] `rename_preview` whose newName equals the identifier at the position returns a coded error (or explicit no-op result) and stages nothing.

## Evidence

- `rename_preview {text:"outer", newName:"outer"}` → editId, totalLocations 1, diff headers only (raw/battery.txt line 92) — see `ai_docs/audits/20260924-0812/report.md`

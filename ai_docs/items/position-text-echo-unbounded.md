# position-text-echo-unbounded — Truncate echoed input in SymbolNotOnLine

**row:** `position-text-echo-unbounded` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/core/request-errors.ts`

## Acceptance

- [ ] `SymbolNotOnLineError` (and any other error that echoes agent input) truncates the echoed `text` to a small bound (e.g. 80 chars + ellipsis) so an error is never larger than its candidate list.
- [ ] Test: a 100 000-char `text` yields an error message under 1 KB.

## Evidence

- TradeWise `symbol_info {file:"src/hooks/useClipboard.ts", line:40, text:"x".repeat(100000)}` → `SymbolNotOnLineError` of 100 153 bytes: the whole input is echoed back (`"xxxx…" is not a code token on line 40; tokens on that line: …`). One bad agent call costs ~25k tokens.
- `request-errors.ts:52` interpolates `text` verbatim; `positionFields.text` has only `min(1)`.
- Source: field test 2026-09-24 (p2d.mjs).

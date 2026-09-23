# source-text-bom-raw-char — source-text-bom-raw-char

**row:** `source-text-bom-raw-char` · **pri:** `Low` · **size:** `S`

# source-text-bom-raw-char — Write the BOM constant as an escape

## Anchors

- `src/core/source-text.ts`

## Acceptance

- [ ] The constant is spelled with a `\uFEFF` escape and behavior is unchanged (existing BOM tests pass).

## Evidence

- Code review of S1 Task 3: line 9 contains the literal character. — cold code review of S1 Tasks 1-22 (2026-09-23).

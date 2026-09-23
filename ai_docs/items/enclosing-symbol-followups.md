# enclosing-symbol-followups — enclosing-symbol-followups

**row:** `enclosing-symbol-followups` · **pri:** `Low` · **size:** `S`

# enclosing-symbol-followups — Fix enclosing_symbol anchor edge cases

## Anchors

- `src/core/enclosing.ts`

## Acceptance

- [ ] `using`/`await using` prefixes are stepped over.
- [ ] The three listed shapes have tests; tokenization is bounded to what the anchor needs.

## Evidence

- Code review of S1 Task 15: `lineAnchor` is called with `codeIdentifiers(index.text)` for the entire file. — cold code review of S1 Tasks 1-22 (2026-09-23).

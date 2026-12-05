# lexer-keyword-member-division — Treat a keyword-named member before / as an operand

**row:** `lexer-keyword-member-division` · **pri:** `Low` · **size:** `S` · **deps:** `lexer-jsx-child-token-positions`

## Anchors

- `src/core/position.ts`
- `test/position.test.ts`

## Acceptance

- [ ] `a.of / b / c` and `x.in / 2 / y` tokenize every identifier.
- [ ] The Known-limits sentence matches the real residue.

## Evidence

- HEAD `src/core/position.ts:122`: `if (prevKind === WORD) return REGEX_AFTER_KEYWORDS.has(prevText);` with no check for a preceding `.`/`?.` (reviewer sketch, position-lexer-hardening #115).

# lexer-slash-context-followups — Resolve slash context after bare of and postfix non-null

**row:** `lexer-slash-context-followups` · **pri:** `Low` · **size:** `S` · **verified:** `6d13258e0c4121636a2be06bedb3d2ed0f688e48`

## Anchors

- `src/core/position.ts`
- `test/position.test.ts`

## Acceptance

- [ ] Locate real divisor identifiers after the contextual identifier in `of / divisor / tail` and after a postfix non-null assertion in `value! / divisor / tail`.
- [ ] Keep regex contents hidden after `for (... of /pattern/)` and after prefix `!`.
- [ ] Keep the same occurrence ordering for ordinary code and compiler-backed TSX fixtures.

## Evidence

- L1, pre-existing, P2, I5. Slash classification treats bare `of` as expression-introducing regardless of grammar and treats postfix `!` as generic punctuation. The valid division expressions can consume the real divisor as regex text.
- Confirmed against the pre-change scanner during cold review of `lexer-keyword-member-division`. The parked member candidate did not fix these distinct triggers.

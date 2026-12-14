# lexer-slash-grammar-cases — Handle slash after await, yield and type arguments

**row:** `lexer-slash-grammar-cases` · **pri:** `Low` · **size:** `S` · **verified:** `fc5f8cd8e007abfa24db7e06fd1d05095f2590cd` · **deps:** `lexer-slash-context-followups`

## Anchors

- `src/core/position.ts`
- `test/position.test.ts`

## Acceptance

- [ ] A divisor is addressable after `await` or `yield` used as identifiers and after a type-argument `>`, or the limit is documented as accepted.

## Evidence

- Pre-existing, I5, P2, L2-L3. These need grammar context. Dropping the no-JSX fast path would cover them but measured about 3x time and about 558 MB more heap on 180 files.

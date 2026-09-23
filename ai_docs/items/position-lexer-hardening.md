# position-lexer-hardening — position-lexer-hardening

**row:** `position-lexer-hardening` · **pri:** `Low` · **size:** `S`

# position-lexer-hardening — Harden the position token lexer

## Anchors

- `src/core/position.ts`
- `test/position.test.ts`

## Acceptance

- [ ] Each listed shape tokenizes correctly with a test.
- [ ] The DOCUMENTED LIMIT comment and AGENTS.md Known limits no longer claim regex literals are unsupported.

## Evidence

- Code review of S1 Task 4: the lexer is a hand-written scanner with no regex-vs-division disambiguation. — cold code review of S1 Tasks 1-22 (2026-09-23).

# known-limits-single-source — Keep the Known-limits paragraph in one place

**row:** `known-limits-single-source` · **pri:** `Low` · **size:** `S`

## Anchors

- `AGENTS.md`
- `ai_docs/architecture.md`

## Acceptance

- [ ] The Known-limits text exists in exactly one file; the other links to it.

## Evidence

- HEAD `AGENTS.md:114` and `ai_docs/architecture.md:63` carry the identical "Owner-only by design: ... No file operations (move/create/delete)." paragraph; this run had to edit both copies twice (position-lexer-hardening, symbol-info-alias-kind).

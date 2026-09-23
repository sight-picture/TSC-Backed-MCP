# symbol-info-alias-type-any — symbol-info-alias-type-any

**row:** `symbol-info-alias-type-any` · **pri:** `Medium` · **size:** `S`

# symbol-info-alias-type-any — Resolve alias symbols in symbol_info

## Anchors

- `src/worker/handlers/symbols.ts`

## Acceptance

- [ ] symbol_info on an imported interface (import specifier and a usage) reports the interface's declared type, not "any".
- [ ] A test on an imported interface pins it.

## Evidence

- Code review of S1 Task 11: `typeOnly` is computed from `sym.flags` of the alias symbol, whose flags are Alias, so the declared-type path is skipped. — cold code review of S1 Tasks 1-22 (2026-09-23).

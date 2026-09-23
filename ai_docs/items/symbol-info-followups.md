# symbol-info-followups — symbol-info-followups

**row:** `symbol-info-followups` · **pri:** `Low` · **size:** `S`

# symbol-info-followups — Polish symbol_info output and tests

## Anchors

- `src/worker/handlers/symbols.ts`

## Acceptance

- [ ] Overloaded function `type` does not repeat all signatures.
- [ ] Default-export names and constructor rendering are decided and tested; overload and generic tests exist.

## Evidence

- Code review of S1 Task 11: `type: checker.typeToString(type)` plus `signatures` duplicate for overloads. — cold code review of S1 Tasks 1-22 (2026-09-23).

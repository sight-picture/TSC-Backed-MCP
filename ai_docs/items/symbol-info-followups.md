# symbol-info-followups — symbol-info-followups

**row:** `symbol-info-followups` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/worker/handlers/symbols.ts`

## Acceptance

- [ ] Overloaded function `type` does not repeat all signatures.
- [ ] Default-export names and constructor rendering are decided and tested; overload and generic tests exist.

## Evidence

- Code review of S1 Task 11: `type: checker.typeToString(type)` plus `signatures` duplicate for overloads. — cold code review of S1 Tasks 1-22 (2026-09-23).
Field test 2026-09-24 (TradeWise): symbol_info {file:'src/lib/api/client/core.ts', line:45, text:'function'} is NOT a NoSymbol error as the description says — it answers the function's info with name:'function'. Types are truncated by the compiler's default typeToString: tradewiseFetch shows '=> Promise<...>' (NoTruncation flag not set).

# symbol-info-alias-kind — Report the imported symbol's kind at an import use site

**row:** `symbol-info-alias-kind` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/worker/handlers/symbols.ts`

## Acceptance

- [ ] symbol_info at a use site bound by an import reports the imported declaration's kind (e.g. `interface`), not `alias`; `name` stays the local name.
- [ ] A contract row (test/tool-contracts.ts, use.ts `Shape[]`) pins `kind`.

## Evidence

- After the S1 fix wave, symbol_info resolves imports for `type`/`declaredAt` (`symbolAt`), but `kind` still comes from `getQuickInfoAtPosition` at the use site, which answers `alias` (verified TS 5.6.3/5.9.3/6.0.3 on test/fixtures/oop/src/use.ts:13). Truthful but less useful to an agent. — S1 final fix wave (2026-09-23).

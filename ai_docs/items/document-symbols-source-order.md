# document-symbols-source-order — Return document_symbols in source order

**row:** `document-symbols-source-order` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/worker/handlers/navigation.ts`

## Acceptance

- [ ] `documentSymbols` sorts symbols by `start` before `capList`, so the list is in source order as the tool description promises and a capped list is the first N declarations of the file.
- [ ] Test: a file whose declarations are not alphabetical (e.g. `b` then `a`) returns them in source order, including with `cap` smaller than the total.

## Evidence

- TradeWise `document_symbols {file:"src/lib/api/client/core.ts", cap:6}` → ADMIN_TRIGGER_TIMEOUT_MS (34), ANALYSIS_TRIGGER_TIMEOUT_MS (35), appendIfDefined (171), authHeaders (225), BACKTEST_TEST_CASE_TRIGGER_TIMEOUT_MS (37), buildApiHref (279) — case-insensitive alphabetical (the compiler's navigation-tree order), while `DEFAULT_TIMEOUT_MS` (line 33, the first declaration) is not in the first 6. Same on DataFreshness.tsx, runScoring.ts, schemas.ts.
- `src/tools/document-symbols.ts` description: "in source order". `navigation.ts:28-46` iterates `tree.childItems` unsorted.
- Source: field test 2026-09-24 (p2a.mjs, p8.mjs).

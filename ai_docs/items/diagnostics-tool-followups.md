# diagnostics-tool-followups — diagnostics-tool-followups

**row:** `diagnostics-tool-followups` · **pri:** `Low` · **size:** `M`

## Anchors

- `src/worker/handlers/diagnostics.ts`
- `src/tools/shape.ts`
- `src/tools/project-diagnostics.ts`

## Acceptance

- [ ] Each gap is fixed or documented, with tests, including the related-info cap.
- [ ] The project_diagnostics description states the first-in-graph-order owner rule.

## Evidence

- Code review of S1 Tasks 16-17. — cold code review of S1 Tasks 1-22 (2026-09-23).
Field test 2026-09-24: diagnostic_details related[] on TS2551 in a TradeWise copy returned file 'C:/Code-Repo/TradeWise/frontend/node_modules/typescript/lib/lib.es5.d.ts' (absolute, outside the copy's root) with no external flag. NoDiagnostic/NoOwner messages also carry absolute paths (~350 B each under a long root).

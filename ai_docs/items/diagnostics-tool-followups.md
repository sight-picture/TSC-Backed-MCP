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

## Notes

2026-12-14 reviewed plan, not implemented (two review rounds still found gaps): keep spanless per-file diagnostics at line 1 (fixes [], no getCodeFixesAtPosition) but EXCLUDE them when `text` is given; red test = tagged template with a lib lacking TemplateStringsArray (noLib TS2318 is an options diagnostic); cap message and related[].message at 2000 and writer deltas at 300 with core/text cutUnits (delta identity is computed earlier in host/apply.ts); add external/queriedFileExternal on topFiles, related, unchecked and the diagnostic_details file; add byCodeOmitted; related-cap test through an extracted helper; the shorter `project` param text must still say first in graph order (tools/list is 21545 of 21548 bytes) with a test; document absolute paths in errors; record that files validation already refuses missing paths and directories. Additive output, no ADR.

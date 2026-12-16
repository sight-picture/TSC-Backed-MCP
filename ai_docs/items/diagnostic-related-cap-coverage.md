# diagnostic-related-cap-coverage — Cover the specified diagnostic related-information boundary

**row:** `diagnostic-related-cap-coverage` · **pri:** `Low` · **size:** `S` · **verified:** `e04dc0bcb3e9b005c18ca02238d73d3b06c56135`

## Anchors

- `test/diagnostic-details.test.ts`
- `src/worker/handlers/diagnostics.ts`

## Acceptance

- [ ] Exercise actual exported diagnosticDetails handler with5 and6 relatedInformation entries, asserting preserved entries/order and absent versus exact relatedOmitted.
- [ ] Use initState on existing oop fixture then actual projectsOf project; temporarily spy its LanguageService getSemanticDiagnostics to return a real-span diagnostic with synthetic relatedInformation. Use real source path/text and no production helper extraction; dispose materialized project/service and restore spies.
- [ ] Record baseline success on unchanged production; prove negative control by temporarily changing cap behavior or omission arithmetic in isolated scratch checkout, showing added assertion fails, then restore. Do not claim old production regression.

## Evidence

Explicit inherited requested test work: original acceptance requires related-cap tests; production RELATED_CAP5 and exact relatedOmitted already correct. No runtime defect severity or old-red product claim. Existing related-information test covers one item only. This is test-only completion, independent of blocked external metadata.

## Notes

Fixture route: initState/projectsOf/ownerOf and real ProjectHost sourceOf; select owned src/bad.ts. Inject semantic diagnostic code2322 at a real span and return no code fixes via scoped LS spy if needed; keep syntactic normal. Handler selection returns injected diagnostic with related list; all fabricated related items use real source. Typecheck fixture with actual TsDiagnostic port. If seam cannot be used without production extraction, stop for plan correction. No dependency on external metadata; no bulk until fixture route and proof observed.

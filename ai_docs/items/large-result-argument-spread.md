# large-result-argument-spread — Keep all module sites before capping

**row:** `large-result-argument-spread` · **pri:** `Medium` · **size:** `S`

## Anchors

- `src/worker/handlers/structure.ts`
- `test/matrix/versions.test.ts`

## Acceptance

- [ ] Exercise module_dependencies on a large valid project. Return exact totals and capped rows without exceeding the argument limit. Preserve ordering, multiplicity and failure behavior.

## Evidence

L2 pre-existing P2 I5. At 1221a19, structure.ts:259 spreads all project sites into one call before capping. A prior 150,000-element statement probe raised RangeError. Require a real tool regression. diagnostics.ts:74,209,212 already uses loops. Edit and include paths split into dependent rows.

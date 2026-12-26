# large-result-argument-spread — Preserve large result sets before caps

**row:** `large-result-argument-spread` · **pri:** `Medium` · **size:** `L` · **verified:** `fe34b0309ad6e77ce99e85b0cebb4bb180d964c2`

## Anchors

- `src/worker/handlers/structure.ts`
- `src/worker/handlers/diagnostics.ts`
- `src/worker/handlers/edits.ts`
- `src/worker/context.ts`
- `src/compiler/config-inputs.ts`
- `src/core/diagnostics-delta.ts`
- `test/matrix/versions.test.ts`

## Acceptance

- [ ] Exercise module_dependencies on a large valid project. Return exact totals and capped rows without exceeding the argument limit.
- [ ] Verify the other unbounded collection paths, including diagnostics, rename locations and include directories. Preserve ordering, multiplicity and failure behavior. Cover each confirmed failing path with a regression.

## Evidence

- L2, pre-existing, P2, I5. A project with more sites than the runtime argument limit aborts module_dependencies before capList. At base 422bd95, `src/worker/handlers/structure.ts:193` uses facts.push(...rows). A 150,000-element probe of this statement returned RangeError Maximum call stack size exceeded on base and the cycle candidate. The probe exercised the statement, not the complete tool.
- Same pattern at `src/worker/context.ts:424`, `src/worker/handlers/edits.ts:39`, `src/worker/handlers/diagnostics.ts:192` and 195, `src/compiler/config-inputs.ts:109`, `src/core/diagnostics-delta.ts:46` and 47. Verify reach separately before changing these sites.

## Context

S2 cycle implementation, 2026-12-26. The cycle projection does not use the legacy edge accumulator. Review the actual program sizes and cap locations before planning.

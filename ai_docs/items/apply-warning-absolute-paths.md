# apply-warning-absolute-paths — Relativize the unchecked-files warning of apply results

**row:** `apply-warning-absolute-paths` · **pri:** `Low` · **size:** `M`

## Anchors

- `src/host/apply.ts`
- `src/tools/shape.ts`

## Acceptance

- [ ] The "excludes files that could not be checked" warning lists workspace-relative paths (external ones flagged as elsewhere).

## Evidence

- HEAD `src/host/apply.ts:77` `skip.size > 0 ? [`diagnosticsDelta excludes files that could not be checked (no healthy project owns them): ${[...(r.unchecked ?? [])].join(', ')}`] : []` — raw paths; writer results were relativized in #111.

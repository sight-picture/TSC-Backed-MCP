# capHits-external-ordering — capHits-external-ordering

**row:** `capHits-external-ordering` · **pri:** `Medium` · **size:** `S`

# capHits-external-ordering — Cap in-root hits before external ones

## Anchors

- `src/core/results.ts`

## Acceptance

- [ ] With more external hits than the cap, in-root hits are still returned first and `omitted` counts the rest.
- [ ] A results test pins the ordering.

## Evidence

- Code review of S1 Task 5: `mergeHits` sorts by absolute path; the in-root/external split happens later in `groupUsage`, after `capList` has already truncated. — cold code review of S1 Tasks 1-22 (2026-09-23).

# callers-callees-followups — callers-callees-followups

**row:** `callers-callees-followups` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/worker/handlers/hierarchy.ts`

## Acceptance

- [ ] `projectsSeeing` runs only when callers are requested.
- [ ] Module-level hits carry a meaningful `src`.
- [ ] Tests cover cap, an external callee and `both`.

## Evidence

- Code review of S1 Task 13. — cold code review of S1 Tasks 1-22 (2026-09-23).
Field test 2026-09-24: reproduced on TradeWise — callers of tradewiseFetch/runScoringFormAction in test files come back as {line:1, text:'', src:'import { beforeEach, describe, ... } from "vitest";', kind:'module'}; the agent cannot find the call site from that hit.

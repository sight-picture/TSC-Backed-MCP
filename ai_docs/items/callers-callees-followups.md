# callers-callees-followups — callers-callees-followups

**row:** `callers-callees-followups` · **pri:** `Low` · **size:** `S`

# callers-callees-followups — Tidy callers_callees and cover its edges

## Anchors

- `src/worker/handlers/hierarchy.ts`

## Acceptance

- [ ] `projectsSeeing` runs only when callers are requested.
- [ ] Module-level hits carry a meaningful `src`.
- [ ] Tests cover cap, an external callee and `both`.

## Evidence

- Code review of S1 Task 13. — cold code review of S1 Tasks 1-22 (2026-09-23).

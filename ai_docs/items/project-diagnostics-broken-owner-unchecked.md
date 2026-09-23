# project-diagnostics-broken-owner-unchecked — project-diagnostics-broken-owner-unchecked

**row:** `project-diagnostics-broken-owner-unchecked` · **pri:** `Low` · **size:** `S`

# project-diagnostics-broken-owner-unchecked — List broken-owner files in project_diagnostics unchecked

## Anchors

- `src/worker/handlers/diagnostics.ts`

## Acceptance

- [ ] A file listed by a broken first owner and a healthy sibling appears in `unchecked` in default mode.
- [ ] A test covers it.

## Evidence

- Code review of S1 Task 16: default mode uses `ownedFiles` over healthy projects only; the broken owner's files silently vanish. — cold code review of S1 Tasks 1-22 (2026-09-23).

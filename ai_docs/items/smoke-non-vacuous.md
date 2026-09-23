# smoke-non-vacuous — smoke-non-vacuous

**row:** `smoke-non-vacuous` · **pri:** `Low` · **size:** `S`

# smoke-non-vacuous — Make the smoke assertions non-vacuous

## Anchors

- `test/smoke/real-repos.test.ts`

## Acceptance

- [ ] find_implementations is asked about a real interface/class discovered by symbol_search and asserts a non-empty or explicitly-empty verified answer.
- [ ] project_diagnostics runs over the whole workspace and asserts `filesChecked` > 0.

## Evidence

- Code review of S1 Task 22: both assertions accept an empty result. — cold code review of S1 Tasks 1-22 (2026-09-23).

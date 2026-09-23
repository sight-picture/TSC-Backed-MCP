# ownership-deterministic-candidates — Sort AmbiguousOwnerError candidates deterministically

**row:** `ownership-deterministic-candidates` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/core/ownership.ts`
- `test/ownership.test.ts`

## Acceptance

- [ ] `AmbiguousOwnerError.candidates` is emitted in a deterministic (sorted) order regardless of project-scan order, and the message reflects that order
- [ ] A regression test asserts the exact candidate order for a file owned by two or more projects

## Evidence

- `AmbiguousOwnerError` (`src/core/ownership.ts:4-7`) stores `candidates` verbatim from `owners.map((o) => o.path)` at `src/core/ownership.ts:24`, so the message text follows whatever order the owner scan produced. Split from `graph-and-ownership-hardening` (whole-branch review 2026-09-21).

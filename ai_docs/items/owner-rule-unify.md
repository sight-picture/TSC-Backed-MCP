# owner-rule-unify — owner-rule-unify

**row:** `owner-rule-unify` · **pri:** `Medium` · **size:** `M`

# owner-rule-unify — Unify the two file-owner rules

## Anchors

- `src/core/ownership.ts`
- `src/worker/context.ts`
- `src/worker/handlers/diagnostics.ts`

## Acceptance

- [ ] One owner rule is used by project_diagnostics, ownerOf and diagnosticsByOwner (or the difference is deliberate and named in code).
- [ ] The S1 spec D1 and project_diagnostics row state the rule; a shared-file test covers each caller.

## Evidence

- Code review of S1 Tasks 16-17: diagnostics.ts `ownerTable` never throws on a shared file, `resolveOwner` does; a file listed by two projects gets different answers per tool. — cold code review of S1 Tasks 1-22 (2026-09-23).

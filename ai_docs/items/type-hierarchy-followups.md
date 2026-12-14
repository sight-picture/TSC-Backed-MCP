# type-hierarchy-followups — type-hierarchy-followups

**row:** `type-hierarchy-followups` · **pri:** `Low` · **size:** `M`

## Anchors

- `src/worker/handlers/hierarchy.ts`
- `src/tools/shape.ts`

## Acceptance

- [ ] A non-type target answers with an explicit error or empty answer, decided and tested.
- [ ] `SuperRef` is defined in the pure results module, not imported from the worker; the collect/skipSelf logic is shared with the query helpers.
- [ ] Tests cover cap truncation, multi-project subs and an external base.
- [ ] supers/subs follow the hit convention (README: every hit carries `line` and `text`): `text` rather than `name`, subs grouped by file like other usage results, and `total`/`omitted` always present (not only when truncated) — or the deviation is decided and documented in the S1 spec row.

## Evidence

- Code review of S1 Task 12. — cold code review of S1 Tasks 1-22 (2026-09-23).
- `typeHierarchyResult` (`src/tools/shape.ts`) emits `name` instead of `text`, a flat `subs` list instead of the grouped usage envelope, and `subsTotal`/`subsOmitted` only when truncated; the README says every hit carries the line and text. — S1 final whole-branch review (2026-09-23), minor 4.

## Notes

2026-12-14 plan: a non-type target today succeeds with empty supers and filled subs; refusing it with InvalidArgument needs operator approval, ADR 0004 and a migration note (recommended). Non-breaking parts: move SuperRef and SymbolItem to core/results.ts, reuse collect from queries.ts in hierarchy.ts, always emit totals, document the flat name. Refuted: the external-base test exists (test/library-reads.test.ts:68-75).

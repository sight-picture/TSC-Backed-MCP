# tools-list-schema-dedup — tools-list-schema-dedup

**row:** `tools-list-schema-dedup` · **pri:** `Low` · **size:** `M`

# tools-list-schema-dedup — Shrink the tools/list schema payload

## Anchors

- `src/tools/schema.ts`
- `src/tools/find-references.ts`
- `src/tools/callers-callees.ts`
- `test/structural/read-surface.test.ts`

## Acceptance

- [ ] Repeated position-field schema/description text is shared, not repeated per tool.
- [ ] The measured SDK `tools/list` size is recorded and `TOOLS_LIST_BYTES_CEILING` is lowered to it.

## Evidence

- Task 20 measurement (proxy serialization): total 23744 bytes, ceiling 23800. — cold code review of S1 Tasks 1-22 (2026-09-23).

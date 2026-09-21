# cross-project-refs-rename — Search sibling projects for references and rename

**row:** `cross-project-refs-rename` · **pri:** `Medium` · **size:** `M`

## Anchors

- `src/worker/handlers.ts`
- `src/compiler/project.ts`
- `src/compiler/edits.ts`
- `test/read-tools.test.ts`

## Acceptance

- [ ] A symbol exported from one project and used in a referencing sibling is found and renamed in both
- [ ] Results still name which projects answered
- [ ] A same-named unrelated symbol in a project that cannot see it is untouched

## Evidence

- References/rename are answered by the ONE project owning the file; the result reports it (project) but a rename can silently miss a sibling project that imports the symbol. — whole-branch review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.

## Context

Solution roots reference leaf projects; composite projects import each other through project references.

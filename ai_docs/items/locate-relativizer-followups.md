# locate-relativizer-followups — locate-relativizer-followups

**row:** `locate-relativizer-followups` · **pri:** `Low` · **size:** `M`

## Anchors

- `src/tools/shape.ts`
- `src/worker/context.ts`
- `src/worker/handlers/navigation.ts`
- `test/helpers/at.ts`

## Acceptance

- [ ] A junction/symlink workspace root yields correct relative paths.
- [ ] The `src` trim is surrogate-safe and an explicit `line`+`position` conflict is rejected.
- [ ] documentSymbols does not silently skip a child without a source file; `at()` matches whole tokens.

## Evidence

- Code review of S1 Tasks 6-9. — cold code review of S1 Tasks 1-22 (2026-09-23).
Field test 2026-09-24: in a copy whose node_modules is a junction INSIDE rootDir, goto_definition/type_hierarchy report library hits as external with absolute paths under the root (e.g. <root>/node_modules/next/.../revalidate.d.ts listed in external[]). With pnpm-style symlinked node_modules every library hit would be flagged external. Also: workspace_status failed[].project is absolute while fan-out failed[].project is relative.

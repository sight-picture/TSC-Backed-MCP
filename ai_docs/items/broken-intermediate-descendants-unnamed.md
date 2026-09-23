# broken-intermediate-descendants-unnamed — Name projects hidden below a broken intermediate tsconfig

**row:** `broken-intermediate-descendants-unnamed` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/compiler/project.ts`

## Acceptance

- [ ] When an intermediate (solution-style) tsconfig is broken at build, the projects reachable only through it are named in `failed` (or a stated reason) instead of silently dropped.
- [ ] A test loads a workspace whose intermediate config is broken and asserts every unreachable project is reported.

## Evidence

- `tolerant` in `buildProjects` (`src/compiler/project.ts` ~109) returns `references: []` for a config broken at build, so `failed` names only the intermediate config and not the packages below it. — S1 fix-wave re-review (2026-09-23), minor 2.

# fanout-refresh-cost — Stop re-reading every tsconfig on each fan-out request

**row:** `fanout-refresh-cost` · **pri:** `Medium` · **size:** `M`

## Anchors

- `src/worker/context.ts`
- `src/compiler/project.ts`

## Acceptance

- [ ] A fan-out request (usage tools, type_hierarchy, callers_callees, symbol_search, both diagnostics tools) does not re-read and re-glob every project's tsconfig when nothing changed (throttle, or invalidate on an mtime/watcher signal).
- [ ] A file created since the last read is still seen, and a tsconfig that breaks or is repaired is still detected; a test pins both.

## Evidence

- `refreshProjects` (`src/worker/context.ts`) calls `readConfigWith` (readConfigFile + parseJsonConfigFileContent, which globs `include`) for every project on every fan-out request; S1 extended the fan-out set to type_hierarchy, callers_callees, symbol_search and both diagnostics tools. Latency risk on large monorepos. — S1 final whole-branch review (2026-09-23), minor 2.

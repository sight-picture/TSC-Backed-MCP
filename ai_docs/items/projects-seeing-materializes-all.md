# projects-seeing-materializes-all — Stop fan-outs materializing every project

**row:** `projects-seeing-materializes-all` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/compiler/project.ts`
- `test/lru-eviction.test.ts`

## Acceptance

- [ ] `projectsSeeing` skips projects that cannot contain the file without building their program (e.g. a cheap pre-filter on config `fileNames`/root dirs and project references), so a fan-out no longer materializes every LanguageService.
- [ ] With `TS_MCP_MAX_MATERIALIZED_PROJECTS` below the project count, a repeated fan-out on one file does not re-materialize unrelated projects (test counts materializations).

## Evidence

- HEAD `d072491` `src/compiler/project.ts:196-201`: `projectsSeeing` calls `p.getProgram().getSourceFiles()` on every project, materializing each one; with the new LRU cap (`lru-eviction-materialized-projects`, PR #79) a below-graph cap makes every fan-out re-materialize whatever the last one evicted. Flagged by that initiative's plan-deepener (Risks a) as a follow-on.

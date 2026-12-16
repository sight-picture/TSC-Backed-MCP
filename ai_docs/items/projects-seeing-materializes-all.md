# projects-seeing-materializes-all — BLOCKED: V3 membership/freshness design and cold-discovery choice

**row:** `projects-seeing-materializes-all` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/compiler/project.ts`
- `test/lru-eviction.test.ts`

## Acceptance

- [ ] `projectsSeeing` skips projects that cannot contain the file without building their program (e.g. a cheap pre-filter on config `fileNames`/root dirs and project references), so a fan-out no longer materializes every LanguageService.
- [ ] With `TS_MCP_MAX_MATERIALIZED_PROJECTS` below the project count, a repeated fan-out on one file does not re-materialize unrelated projects (test counts materializations).

## Evidence

L0; pre-existing; P2; I5. Current project.ts:247-248 calls every ProjectHost.getProgram, which can re-create an evicted service through getLanguageService/materialize. Shared consumers: queries.ts:76; hierarchy.ts:169,263; edits.ts:56; context.ts:287; ResolveReader singleton fallback also shares lookup.

This-session focused admitted compiler probe reported3 initial actual createLanguageService calls and2 unrelated calls after manually evicting two unrelated hosts. It transpiles current project.ts and uses unchanged primary-dist dependencies; it is not a handle/enforceCap/pinning/full-suite proof. Raw original combined tool output retained at C:/Users/daryl/.codex/scratch/tsc-rem-20261216/projects-seeing/probe.log. Existing imports fixture shows a Program member absent from config fileNames; current library/physical-alias contracts also rule out naive root/reference exclusion.

## Context

BLOCKED pending user V3 design direction and cold-discovery acceptance. Retained lightweight compiler-derived membership plus complete freshness surviving eviction is plausible, not an implementation-ready cache. Config/root/reference-only filters can omit valid imports. No retained Program/SourceFile/LanguageService objects, changed result completeness, stale physical negatives, or narrowed invalidation/pinning guarantees are authorized.

Question sent: may further design retain lightweight membership/freshness and allow unknown/stale projects to materialize for discovery while unchanged repeated fan-outs avoid unrelated materialization? Acceptance wording is preserved pending answer. If cold calls must avoid unrelated initial builds too, design stronger discovery before coding. A full read-set/invalidation design, exact budget and fresh cold review are still required after direction approval. No implementation or product change.

## Notes

ScriptVersions broad catch at snapshot-host.ts:54 was reviewed separately: opaque versioning plus ts.sys unavailable-text behavior gives no demonstrated V1 harm. Named internal category conflation only; no new P2 row or cache prerequisite follows. If a new cache interprets missing as existence proof, it must treat ambiguity conservatively and prove its own contract.

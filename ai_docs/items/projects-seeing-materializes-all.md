# projects-seeing-materializes-all — Avoid unrelated fan-out materialization

**row:** `projects-seeing-materializes-all` · **pri:** `Low` · **size:** `M`

## Anchors

- `src/compiler/project.ts`
- `src/compiler/snapshot-host.ts`
- `test/lru-eviction.test.ts`

## Acceptance

- [ ] Unknown or stale projects may cold-build for discovery. After actual cap enforcement, unchanged repeated fan-outs preserve all results and create no unrelated LanguageServices, including requesting-host eviction and pinned projects.
- [ ] Preserve import-only, transitive, external/library, overlapping-root and physical-alias membership, graph order, reader fallback, broken projects, refresh/reload/invalidate and request interleaving.
- [ ] Retain no compiler objects. Certify evicted negatives only with complete freshness and conservative effective compiler name matching; uncertain state uses the authoritative compiler path.
- [ ] Observe the regression failing on old code through real handle/cap/pin paths and actual createLanguageService counts; complete the mutation, compiler-matrix and full validation in the reviewed plan.

## Evidence

L0 / pre-existing / P2 / I5. Current projectsSeeing at project.ts:247-248 calls every getProgram, which can recreate an evicted service through getLanguageService/materialize. Shared read, hierarchy, rename and reader-fallback consumers are listed in the canonical plan.

The earlier admitted probe reported three initial and two repeated unrelated creations after manual eviction; it is not actual cap, pinning or full-suite proof. Original combined output remains in the session scratch projects-seeing/probe.log.

## Context

| Decision | State |
|---|---|
| Cold discovery | Operator approved 2026-12-16: “Approve the design direction; allow cold discovery builds” |
| Design | Fresh amended technical review PASS; [canonical plan](../plans/2026-12-16-project-membership-freshness.md) |
| Mechanism | Fresh-LS-only host observation certificate and ordered filename strings; live LS synchronization unchanged |
| Name matching | Preserve effective LS case-insensitive canonicalization independently of platform physical-path matching |
| Future authorization | Design-only approval; implementation has not started |
| D6 | Whole future change is 14 unique files. Obtain budget check-in and separate implementation authorization before coding |
| Scope | One mechanism, M; no arbitrary config/root prefilter, public API, new dependency or retained compiler object |

## Notes

- The original cheap config/root/reference-only suggestion is superseded: valid imports can fall outside config fileNames.
- Scope and proof apply to the actual configured host and inspected supported compiler adapters, not arbitrary LanguageServiceHost configurations.
- Snapshot-host broad exception categorization remains the previously named I6 observation; no demonstrated V1 harm or new prerequisite follows.

2027-01-01 review at 8d3121e. Implementation authorized incl 14 files. Recheck both original and realpath lexical matches before physical membership. Retain cold discovery and authoritative fallback.

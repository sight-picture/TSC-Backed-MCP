# Project membership and freshness

<!-- purpose: Internal design for membership surviving LanguageService eviction. -->
<!-- scope: in-repo; artifact: plan; status: active -->

| Field | Value |
|---|---|
| Owning item | [projects-seeing-materializes-all](../items/projects-seeing-materializes-all.md) |
| Direction | Operator approved: “Approve the design direction; allow cold discovery builds” |
| Design status | Cold technical design review PASS; implementation remains unauthorized |
| Implementation | Not authorized; delivered remediation target remains 20 |
| Future blocker | D6 check-in for 14 unique files, plus separate implementation authorization before coding |
| Prerequisites | None outside feature area identified |
| One-way doors | None expected: no public interface, persisted format, external dependency or trust boundary change |
| Evidence baseline | a8b1543285e126c10dca1ad1e242a1d3d5037c8d; re-derive against implementation head |

## Requirements and envelope

| Tag | Requirement |
|---|---|
| required | Preserve all current Program membership results, graph order, broken-project attribution and caller result shaping |
| required | Allow unknown/stale cold discovery; unchanged repeated fan-outs after actual cap enforcement create no unrelated LanguageServices |
| required | Survive LS eviction without retaining Program, SourceFile, TypeChecker, DocumentRegistry, LS or compiler objects |
| required | Introduce no stale negatives for source/import, resolution, config refresh, invalidate, reload or physical aliases |
| required | Preserve epochs, request interleaving, direct-call sync, pins and between-request eviction |
| enabling | Retain complete cold-build host observations as primitive arguments and typed digests |

| Boundary | Contract |
|---|---|
| Envelope | Unattended worker; overlapping async requests; disk changes between requests; invalidate may interleave during yields |
| Observation | Synchronous reads retain existing non-atomic filesystem guarantee; no transactional snapshot |
| Direct callers | Outside begin/endRequest, preserve full per-call compiler synchronization |
| Compiler | Identity fixed for worker lifetime; preserve existing restart/reload resolution behavior |
| Non-goals | Zero cold builds; zero filesystem reads; faster positive projects; independent resolver/watcher; freshness changes; public metrics/flags; peer-repo smoke; generic cache framework |

## Root cause and complete caller sweep

L0 / pre-existing / P2 / I5: fan-out calls every project's getProgram, recreating unrelated services that normal LRU enforcement evicted.
Keep the existing item open until implementation and validation satisfy its acceptance.

| Evidence | Mechanism |
|---|---|
| src/compiler/project.ts:90-123,137-143,247-248 | projectsSeeing → getProgram → getLanguageService → materialize; eviction retains versions but loses membership |
| src/worker/context.ts:87-101 | enforceCap disposes least-recently-used unpinned services |
| src/worker/handlers/queries.ts:76 | References / implementations |
| src/worker/handlers/hierarchy.ts:169,263 | Subtypes / callers |
| src/worker/handlers/edits.ts:56 | Rename |
| src/worker/context.ts:287 | Graph-first singleton resolveReader fallback |

Use the shared projectsSeeing seam.
Keep ownership, symbol search and diagnostics routing unchanged.

## Existing freshness contracts

| Owner | Existing behavior to preserve |
|---|---|
| compiler/project.ts beginRequest | Every handle increments global epoch, including ping/invalidate while another handler is paused |
| ProjectHost host version | epoch:config-generation while a request is open; undefined outside requests; refresh increments generation |
| compiler/snapshot-host.ts | Stat-gated content hash; forced bump catches same-stat apply/revert; documented peer same-stat blind spot; missing sentinel does not prove absence |
| compiler/config-inputs.ts | Config/extends reads and glob-directory stamps; symlink/literal includes; existing coarse-time and race-margin limitations |
| worker/context.ts refreshProjects | Preserve broken last-good nodes, repair missing hosts; graph-shape changes require reload |
| compiler/project.ts materialize | Fresh LS and registry; host snapshot text from ts.sys.readFile |
| programSource | Direct compiler lookup, physical target lookup, physical source scan; operation-scoped physical SourceFile cache |
| worker/handlers.ts finally | Evict only with zero requests in flight; pins may exceed cap |

## Data, ownership and lifetime

Add one internal module: src/compiler/project-membership.ts.
ProjectHost owns at most one optional cold-build certificate independently of LS ownership.

| Field | Primitive representation |
|---|---|
| generation | ProjectHost node-generation number |
| forcedRevision | ScriptVersions monotonic revision number |
| sourceNames | Ordered string[] copied from cold Program.getSourceFiles(), preserving compiler spelling |
| reads | Deduplicated map: host operation + losslessly encoded primitive args → typed digest/scalar result |
| complete | Certificate presence means complete; uncertainty leaves it absent |

| Rule | Action |
|---|---|
| Retention | Retain strings/numbers/digests only; no compiler objects, functions or closure graphs |
| Encoding | Hash text/list results with type and length framing; retain no source/config/package text or returned result arrays |
| Memory | O(sum of cold observations and member path lengths) across current hosts; independent of request/target/eviction count |
| Replacement | Discard/replace old certificates; never accumulate incremental history |
| Limits | Keep existing worker heap ceiling; impose no new fixed byte cap narrowing supported workspace size |
| Graph replacement | New hosts have no certificates; old metadata follows existing object lifetime |

## Cold observation and publication

Collect only LS creation and its FIRST getProgram synchronization.
Never replace a certificate with an incremental trace: TS can reuse resolutions without rereading their dependencies.

| Observed operation | Required retained input/result |
|---|---|
| getScriptVersion | Path and returned version; compare forced revision |
| getScriptSnapshot | Path and independent digest of underlying ts.sys.readFile text, including undefined |
| fileExists | Path and boolean; false is a dependency |
| readFile | Path, encoding and typed text/undefined digest |
| readDirectory | Path, extensions, excludes, includes, depth and ordered-list digest |
| directoryExists | Path and boolean |
| getDirectories | Path and ordered-list digest |
| getDefaultLibFileName | Deterministic compiler/options result |
| Roots/options/current directory | Cover through host lifetime and generation |

| State/event | Transition |
|---|---|
| Initial host | Certificate absent |
| Fresh LS first program | Collect complete observations without changing values given to TS |
| Publication | Copy ordered filenames; replay all reads synchronously against owning functions; publish only when values and generation/revision match |
| Undefined program | Keep certificate absent; continue existing compiler path |
| Inconsistent repeated read | Keep certificate absent |
| ScriptVersions missing sentinel, ambiguous/thrown IO, unsupported args/results | Keep certificate absent; never infer absence |
| Later live LS sync | May retain or invalidate old certificate; cannot publish an incremental replacement |
| Replay mismatch | Discard certificate; use compiler |
| Later eviction + cold discovery | May publish a fresh complete certificate |
| refresh | Clear certificate immediately; also increment node generation |
| invalidate | Existing all-project bump loop changes revision in every host |
| reload / graph repair rebuild | New hosts start unknown |
| evict | Dispose LS only; retain certificate and existing versions |

Replay getScriptVersion may update its existing hash cache.
It must not bump forcedRevision, materialize LS or touch lastUsed.

Replay snapshot text independently of the version cache on every validation.
Version equality alone cannot certify unchanged text.

Add a readonly ScriptVersions revision incremented by bump only.
Reuse existing invalidate propagation; add no second invalidation protocol.

Publication replay rejects inputs changed during collection.
Preserve existing synchronous observation semantics rather than claiming an atomic filesystem snapshot.

## Membership lookup

| Step | Action |
|---|---|
| 1 | Visit projects in graph order; preserve caller healthy filtering |
| 2 | Materialized project: always run existing programSource(p.getProgram(), file), preserving live sync/use stamp |
| 3 | Evicted project: require certificate, equal generation/revision and unchanged known ConfigInputs; otherwise compiler fallback |
| 4 | Replay every observation on every lookup; retain no epoch memo or validated flag |
| 5 | Apply conservative lexical predicate below; direct lexical candidate wins before physical reads |
| 6 | Otherwise resolve target and all source names physically anew; preserve programSource order/errors and physical pathKey comparison |
| 7 | Certain absence from both lexical and physical sets: skip without getProgram/getLanguageService/lastUsed |
| 8 | Positive, stale or unknown: call existing getProgram and programSource; cold creation may publish a replacement |

Return compiler membership, never a certificate-only positive.
False positives cost a build; uncertainty must never exclude a project.

Add no await, active-request eviction, forced rebuild or disposal of a service another request holds.
Full replay each lookup prevents resumed requests from reusing a verdict predating another handle/invalidate.

### Compiler lexical equality

| Rule | Exact algorithm |
|---|---|
| Effective policy | Host has NO useCaseSensitiveFileNames callback; LS defaults to FALSE on every OS, including Linux |
| Preserve semantics | Do not add that callback; do not substitute ts.sys.useCaseSensitiveFileNames or platform pathKey |
| Normalize | Owning compiler runtime-exported getNormalizedAbsolutePath(name, dirname(node.path)) |
| Canonicalize | Owning compiler runtime-exported createGetCanonicalFileName(false)(absoluteName) |
| Compare | Exact compiler string equality for query and ordered source spellings; a conservative superset may only add positives |
| Adapter | Narrow runtime-checked internal adapter in project-membership.ts; retain string keys only, no function/compiler in certificate |
| Unknown | Missing/nonfunction helper or unsupported path form → existing compiler fallback |
| Physical comparison | Separate, newly resolved realpaths; existing platform pathKey and ENOENT/ENOTDIR/other-error behavior |
| Regression | Linux Program containing /repo/Foo.ts directly accepts /repo/foo.ts even if physical query path is absent; preserve candidate |

Use compiler stateless helpers, including Unicode casing; do not reimplement lowercase.
TypeScript toPath normalizes rooted paths directly; getNormalizedAbsolutePath is a conservative comparison, not identical implementation.

## Bounded cold-trace proof

| Inspected compiler source | Adapter / snapshot acquisition | Fresh registry |
|---|---|---|
| TS5.6.3 typescript.js | 149797-149823 / 149918-149942 | 140901-140906 |
| TS5.9.3 typescript.js | 152786-152846 / 152914 | Factory 143881 |
| TS6.0.3 typescript.js | 153456-153516 / 153584 | Factory 144553 |

| Actual host inventory | Proof consequence |
|---|---|
| Supplied | Roots, versions, current directory, project version, options, snapshots, default-lib path, fileExists/readFile/readDirectory/directoryExists/getDirectories |
| Absent | Custom resolution, global typings cache, symlink cache, realpath, parsed-command-line, getProjectReferences, source redirect, case sensitivity callback |
| Fresh registry | First build cannot inherit earlier build answers; internal deduplication does not weaken cold trace |
| Config parsing | Outside trace; protected by existing ConfigInputs/generation |
| Default library | Path selection is fixed compiler/config state; text comes through snapshots |
| Filename list | Sufficient for this host with project-reference redirects absent; do not generalize to arbitrary hosts |

A fresh LS's membership depends on fixed compiler/config inputs and host answers.
A different resolution decision must first encounter a changed host answer along the deterministic old query trace; full replay detects that divergence.

Bound this argument to the actual host and inspected supported adapters.
Re-establish it when compiler implementations or supplied callbacks change; do not claim arbitrary/future LS-host proof.

## Invalidation matrix

| Event | Required route |
|---|---|
| Source edit; import add/remove; transitive/external edit | Independent cold snapshot/version replay changes → unknown → compiler |
| New/deleted file; missing import/type package appears | fileExists/readFile/directory observation changes; config globs also use existing refresh |
| package.json types/exports/name/version; resolution shadowing | Positive/negative lookup/read observations change |
| Config/extends/options/root set | Existing refresh changes generation; certificate refuses changed/unknown ConfigInputs even before refresh |
| Referenced project add/remove | Preserve existing reload contract |
| Broken project / repair | Preserve healthy/failed routing; replacement hosts unknown |
| invalidate same-size/same-mtime, including identical bytes | Every project's revision changes; no epoch workaround |
| New request / overlap / resume | Replay anew; live compiler keeps epoch synchronization |
| Junction/symlink retarget, even same bytes/stats | Resolve target and all source realpaths anew |
| Compiler package changes on disk | Keep already resolved worker module until existing restart behavior |
| IO ambiguity / missing version / unsupported observation | No negative certificate; existing compiler errors/fallback |

## Decisions

| Chosen / rejected | Gate and reason |
|---|---|
| Choose cold-only trace + evicted negatives | G1 preserves results; K1 avoids independent resolver; K2 preserves live/pin lifecycle |
| Reject config fileNames/root/reference-only filters | G1 fails imported/external/sibling membership |
| Reject live-project-only lookup | G1 loses evicted-project hits |
| Reject retain-all LS/compiler objects | Defeats required eviction memory ownership |
| Reject incremental certification | Cached resolution leaves incomplete read-set |
| Reject global epoch invalidation | Unchanged fan-outs/ping repeat cold discovery |
| Reject retained physical mappings | Links can retarget between operations |

Replay may read/hash all source texts and re-walk queried directories.
Optimize unrelated LS construction and retained semantic memory; promise neither zero IO nor a latency improvement.

## Tests and execution

Acceptance belongs to the [owning item](../items/projects-seeing-materializes-all.md).
The following checks implement that contract without duplicating its acceptance definition.

| Existing fixture | Required observable regression |
|---|---|
| test/lru-eviction.test.ts | Real handle fan-outs, cap=1/2; spy actual createLanguageService; old code fails; repeat preserves results with zero unrelated creations |
| Same fixture | Include owner evicted by first discovery order; different-project real preview pin above cap; repeat target calls avoid unrelated creation |
| Existing paused-request case | Keep no eviction while diagnostics yields |
| test/project.test.ts + existing matrix | Import-only, lib, transitive, external, overlapping-root membership; graph-first healthy reader and original NoOwner |
| Same fixture/matrix | Case-varied direct lookup both directions on case-sensitive OS; Unicode special cases; compare actual compiler membership separately from physical aliases under TS5.6/5.9/6 |
| test/refresh.test.ts | Warm-negative source import add/remove; missing module appear/delete; package types/exports retarget; higher-priority resolution candidate; config/extends/options; root create/delete; reload graph add/remove |
| Existing project/refresh fixtures | Junction retarget with same bytes/stats; preserve semantic results and restart warm exclusions after required discovery |
| test/request-scoped-sync.test.ts | invalidate during diagnostic yield; resumed lookup sees revision; direct calls outside request still synchronize |
| Existing fixtures above | Missing version never certifies negative; snapshot/read observations detect changes when version cache does not |
| Existing cross-project/alias/matrix owners | Run unchanged contracts; select exact paths using rg before editing |

Use controlled utimes/events, never wall-clock sleep gaps.
Count real compiler service creations; manual eviction alone is insufficient.

| Sequence after future authorization | Required action |
|---|---|
| 1 | Extend existing regression and observe failure on old code; preserve raw machine-gated log |
| 2 | Add primitive helper, cold certificate, shared lookup and ScriptVersions revision; extend behavior fixtures |
| 3 | Update obsolete cap comment and tool-surface lifetime description; preserve epoch/cap/pins |
| 4 | Run scoped regressions and supported matrix, then full gate; one cold implementation review and fix round |
| 5 | backlog: sync ai_docs/backlog.md through sanctioned root writer |

| Gate | Command shape |
|---|---|
| Typecheck | node C:/Users/daryl/.claude/scripts/validation-gate.mjs -- node <native npm-cli.js> run typecheck |
| Scoped | Machine-gated native node node_modules/vitest/vitest.mjs run test/lru-eviction.test.ts test/project.test.ts test/cross-project-refs.test.ts test/refresh.test.ts test/request-scoped-sync.test.ts plus selected existing alias/matrix owners |
| Full | just machine-validate |

Run gates sequentially in the checkout; preserve original status and raw logs.
No implementation verification is claimed by this design.

## Exact budget and authorization

| Group | Unique planned files |
|---|---|
| Implementation source, 4 | src/compiler/project-membership.ts (new); src/compiler/project.ts; src/compiler/snapshot-host.ts; src/worker/context.ts (obsolete comment) |
| Implementation tests, 4 | test/lru-eviction.test.ts; test/project.test.ts; test/request-scoped-sync.test.ts; test/refresh.test.ts |
| Runtime documentation, 1 | ai_docs/tool-surface.md |
| Design publication, 4 | ai_docs/backlog.md; ai_docs/items/projects-seeing-materializes-all.md; ai_docs/plans/2026-12-16-project-membership-freshness.md; ai_docs/README.md |
| Future change record, 1 | CHANGELOG.md |
| Total | 14 unique files; 1 new internal module; 0 unrequested public interfaces; 0 dependencies |

| Authorization boundary | Rule |
|---|---|
| Current design | Four Markdown files; technical design approved; docs review required |
| Whole future change | Obtain D6 check-in and separate implementation authorization before coding beyond delivered target 20 |
| Required coverage | Do not cut tests/code to fit ten; check in before any additional file expansion |
| D8 | No one-way door expected; escalate if final implementation introduces one |
| Design blockers | Route as I8 design changes; never implement a partial certificate |

## Findings and open questions

| Item | Disposition |
|---|---|
| Tracked fan-out defect | L0/pre-existing/P2/I5; existing owning item remains open |
| snapshot-host broad catch | Named once: IO categories collapse to missing; L3/non-P0/I6, no demonstrated V1 harm; no row/prerequisite |
| Cold technical review | PASS; preserve canonical predicate, bounded trace, replay cost/memory and complete caller sweep |
| Product decisions outstanding | None for approved design direction/cold discovery |
| Future implementation blockers | D6 14-file check-in; separate implementation authorization |

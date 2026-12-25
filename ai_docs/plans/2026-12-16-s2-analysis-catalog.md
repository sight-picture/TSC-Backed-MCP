# S2 — analysis catalog plan
<!-- purpose: Plan catalog slice S2; distinguish proposed work from inspected shipped scope. -->
<!-- scope: in-repo -->
<!-- artifact: plan -->
<!-- status: active -->

## Authority and execution boundary

| Field | Contract |
|---|---|
| Baseline | d9e7dec7e7c926fb67bbf750bda553ae353f7ce1; inspected 2026-12-16. Re-derive source before implementation |
| Authority | [Parent design](../design/2026-09-21-tsc-mcp-design.md), amended by [S1](../design/2026-09-23-s1-read-surface-design.md); this plan proposes work and approves no public contract |
| Requirements | R1 plan the catalog slice; R2 ground proposed work in current source; R3 route work through stable backlog IDs |
| Non-goals | Implement tools now; change schemas/ratchets; approve dependencies, trust boundaries or persisted formats; recreate shipped LRU |
| Assumptions | Source establishes shipped presence; test files establish coverage intent, not current passing status |
| Envelope | Agents use multiple workspaces and overlapping interruptible requests; each worker uses its workspace compiler. Do not narrow existing concurrency guarantees |
| Prerequisites | Record operator decisions for public APIs, tools/list growth, new dependencies and persisted undo before dependent implementation; cold-plan each mechanism |
| Budget | This planning change: documentation and backlog tracking only (31 files, over the 10-file check-in; landed on the operator instruction of 2026-12-25 to land this branch); zero production files/public interfaces. Future L rows need measured file lists and operator D6 check-in before over-budget work |
| Optional work | None |

Linked future rows are filed in the [backlog](../backlog.md); the operator approved publishing these plans and rows on 2026-12-25. Source citations were re-checked against 2e6d392. Publishing these plans does not approve them or any proposed API.

## Status and proposed scope

Active records open proposed mechanisms and unresolved operator contracts; none of these tools is registered at the inspected baseline.


Required R1: enumerate the 14 remaining read tools: project_graph, module_dependencies, find_circular_imports, check_layer_violations, get_complexity_metrics, get_coupling_metrics, get_cohesion_metrics, find_unused_symbols, find_unused_imports, find_duplicated_code, type_coverage, test_reference_map, test_related_files, semantic_grep. Cross-check parent design:174–178 and S1 amendments; do not resurrect absorbed tools.

Enabling R1/R2: propose compiler-neutral facts extracted through compiler/ and consumed by analysis/; keep compiler imports out of analysis. Start with module/project graph facts and dependency reads; then circular imports/layer rules, metrics/hygiene/type coverage/test references, semantic_grep last. Each family is a separate future reviewed implementation slice, with shared prerequisites explicit, rather than one unbounded implementation PR.

Required R1: for each tool, record purpose, intended owner/sees/all-project routing, input/output questions, bounded results and failure behavior, fixture oracle and version-matrix evidence needed. Preserve S1 cap/failed/external conventions where applicable. Define metric formulas, duplicate normalization/thresholds, any-density denominator, unused export reachability, test-file classification and layer-rule compatibility as proposed semantics to settle before implementation. Do not assert a guessed formula or rule schema is already approved. Verify actual Jedi rule format before a future adapter is designed.

Required R1/R2: semantic_grep must exclude strings/comments/regex/JSX text while retaining expressions; matrix fixtures cover these distinctions and CRLF/BOM/UTF-16. Caller regex must have an enforceable execution bound, not just a synchronous timeout checked after matching. Future design must demonstrate a host-responsive cancellation/budget path before approving a regex execution mechanism; no new worker/retry framework is authorized by this docs row.

Verification proposals: known graph edges/cycles and broken siblings; exact named metric examples; unused imported/exported symbol reachability; duplicate near misses; explicit any/implicit any cases; test reference ambiguity; adversarial regex duration in an isolated bounded execution context. Negative fixtures must catch wrong facts rather than merely compare snapshots. New tool implementations need observed failing baseline cases; none are run for this docs PR.


## Tracked work and ordering

| Row | Dependencies | Proposed deliverable |
|---|---|---|
| [catalog-s2-contract-decision](../items/catalog-s2-contract-decision.md) | None; operator decision required | BLOCKED: operator public read contracts and tools/list budget — record S2 result/input semantics, formulas, layer-rule compatibility and budget decisions |
| [catalog-s2-module-graph](../items/catalog-s2-module-graph.md) | catalog-s2-contract-decision | Compiler-neutral module facts plus project_graph/module_dependencies; exact edges and project attribution on solution/broken-sibling fixtures. Parent:174; compiler/project.ts; core/tsconfig-graph.ts. Creates the shared facts seam; future plan must justify production-file spread |
| [catalog-s2-import-cycles](../items/catalog-s2-import-cycles.md) | catalog-s2-module-graph | find_circular_imports over the same module graph; exact cycle membership and acyclic negative. Parent:174; proposed analysis module |
| [catalog-s2-layer-rules](../items/catalog-s2-layer-rules.md) | catalog-s2-module-graph | check_layer_violations with verified existing Jedi-compatible rule format; valid forbidden edge reported and allowed edge absent. Parent:184; facts seam |
| [catalog-s2-complexity](../items/catalog-s2-complexity.md) | catalog-s2-contract-decision | get_complexity_metrics with decided formula and exact branch fixture oracle. Parent:175; compiler facts adapter |
| [catalog-s2-coupling](../items/catalog-s2-coupling.md) | catalog-s2-module-graph | get_coupling_metrics using decided graph relationship measure, exact coupled/uncoupled oracle. Parent:175 |
| [catalog-s2-cohesion](../items/catalog-s2-cohesion.md) | catalog-s2-contract-decision | get_cohesion_metrics with decided member-use definition and exact fixture score. Parent:175 |
| [catalog-s2-unused-symbols](../items/catalog-s2-unused-symbols.md) | catalog-s2-module-graph | find_unused_symbols whole-program/export reachability; reachable export excluded, unreachable reported. Parent testing strategy explicitly distinguishes TS local diagnostics |
| [catalog-s2-unused-imports](../items/catalog-s2-unused-imports.md) | catalog-s2-contract-decision | find_unused_imports with compiler-neutral results; side-effect/type-only/used-import distinctions match decided semantics. Parent:176 |
| [catalog-s2-duplicate-code](../items/catalog-s2-duplicate-code.md) | catalog-s2-contract-decision | find_duplicated_code with decided normalization and threshold; true duplicate and near-miss fixtures. Parent:176 |
| [catalog-s2-type-coverage](../items/catalog-s2-type-coverage.md) | catalog-s2-contract-decision | type_coverage with decided any-density denominator; exact explicit/implicit-any fixture coverage. Parent:172,206 |
| [catalog-s2-test-references](../items/catalog-s2-test-references.md) | catalog-s2-module-graph | test_reference_map/test_related_files share static test-reference facts; decided classification and exact forward/reverse fixture relation. Parent:177 |
| [catalog-s2-semantic-grep](../items/catalog-s2-semantic-grep.md) | catalog-s2-contract-decision | semantic_grep with real enforceable execution bound and compiler-based excluded ranges; comments/literals excluded, expression hits retained, adversarial regex cannot hang host. S1 Out of scope/deferred and review record |

## Validation commands (future execution)

Run from checkout root. First verify node_modules/vitest/vitest.mjs exists; if absent, satisfy [runtime](../runtime.md) installation prerequisites. Do not invoke extensionless npm/npx directly through the machine gate.

- just machine-validate typecheck
- just machine-validate test
- just machine-validate (full ci recipe)
- node C:/Users/daryl/.claude/scripts/validation-gate.mjs -- node node_modules/vitest/vitest.mjs run test/structural test/registration.test.ts

Use existing tests/fixtures before adding new ones; require observed failing baseline and passing corrected behavior for new implementation regressions. Matrix checks use 5.6.3, 5.9.3 and 6.0.3. Preserve first failures; no retry-to-green. These commands have not been run for this documentation change.

## Decisions, prerequisites and questions

| Decision | Reason / rejected alternative |
|---|---|
| Reuse existing compiler/runtime seams | Fewest parts; do not create a second disk writer or copy hash/diff logic |
| Separate mechanisms through dependency rows | Each future PR must be complete; no half-migrated store or silently dropped output |
| Preserve operator gates | This documentation does not authorize schema, budget, dependency or persistence changes |
| Verify behavior at lowest useful level | Named fixture oracles catch wrong results; snapshots alone do not prove semantics |

Open questions are recorded in the linked operator-decision row. Resolve its semantics before code; record answers and leave unresolved work blocked. Every row needs a cold implementation plan with exact files and checks.

## Closeout

Verify all linked IDs/dependencies against the live backlog; update only delivered rows and record exact head/test evidence. A docs-only plan PR needs link/marker checks and its required CI gate; no product test claim is implied.

- [ ] backlog: sync ai_docs/backlog.md

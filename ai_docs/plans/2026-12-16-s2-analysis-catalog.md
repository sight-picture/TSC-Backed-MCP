# S2 — analysis catalog plan
<!-- purpose: Plan catalog slice S2; distinguish proposed work from inspected shipped scope. -->
<!-- scope: in-repo -->
<!-- artifact: plan -->
<!-- status: active -->

## Authority and execution boundary

| Field | Contract |
|---|---|
| Baseline | d9e7dec7e7c926fb67bbf750bda553ae353f7ce1; inspected 2026-12-16. Re-derive source before implementation |
| Authority | [Parent design](../design/2026-09-21-tsc-mcp-design.md), amended by [S1](../design/2026-09-23-s1-read-surface-design.md); approved contracts below govern implementation |
| Requirements | R1 plan the catalog slice; R2 ground proposed work in current source; R3 route work through stable backlog IDs |
| Non-goals | Implement tools or migrate persisted data in this decision record |
| Assumptions | Source establishes shipped presence; test files establish coverage intent, not current passing status |
| Envelope | Agents use multiple workspaces and overlapping interruptible requests; each worker uses its workspace compiler. Do not narrow existing concurrency guarantees |
| Prerequisites | Cold-plan each mechanism. Check the file budget before implementation |
| Budget | Operator requested the complete 24-row approval update. Check the actual implementation file count per change set |
| Optional work | None |

## Approved contracts

Operator approved S2–S4 on 2026-12-26. These decisions supersede the proposal and resolve the contract-decision row for this slice.

### Shared decisions

- Keep one catalog of 64 tools (24 shipped, 14 new reads, 13 new pairs). Retain the 400-character description limit. Measure the full writable list through the real SDK client per PR. Ratchet the ceiling to that exact UTF-8 byte count, starting from 21,668 bytes. Operator authorization ends at 60,000 bytes. Escalate before exceeding it.
- Use the workspace compiler and Node built-ins. Keep compiler objects in the adapter. Verify on TS 5.6.3, 5.9.3 and 6.0.3.
- Preserve [S1](../design/2026-09-23-s1-read-surface-design.md) workspace selection, ownership, relative paths, external flags, project attribution and partial failures. Mark conclusions dependent on incomplete coverage. Deduplicate before counting. Default cap 100, maximum 500. Compute metrics and graph membership before truncation.

### Graph address decision

Operator approved on 2026-12-26 for project_graph, module_dependencies and find_circular_imports.

- Keep each compiler and config spelling independently addressable. For physically contained paths use a slash-normalized relative spelling that resolves to the same identity, including ../real/a.ts under a junction root. Use the exact absolute spelling only where no relative address round-trips, e.g. across drives. External flags follow physical containment.
- Replay a returned project and files together on an unchanged graph. Preserve owner failures on explicit selection even when an unfiltered read returned a partial row. Preserve exact Program membership among healthy owners and reject ambiguous non-exact aliases.
- All three graph tools use this policy. See [ADR 0008](../../docs/adr/0008-graph-address-identity.md) and [migration note](../../CHANGELOG.md).

### S2 reads

Default to the workspace. Accept optional project and files filters. Build complete graphs before filtering reported results.

| Tool | Contract |
|---|---|
| project_graph | Config path identity, direct project references, owned-file counts, broken and missing references. |
| module_dependencies | Directed edges with project, source, resolved target, original specifier, location and kind. Include imports, re-exports, type-only edges, literal dynamic imports and literal require calls. Report unresolved and nonliteral targets separately. |
| find_circular_imports | One strongly connected component per cyclic group per project, including self-loops. Default to runtime edges. Opt in to type-only edges. |
| check_layer_violations | Jedi layers as string[][], highest first. Plain names match whole components, dotted names match workspace-relative module prefixes. First match wins. Reject duplicate patterns across layers. Flag lower-to-higher edges including type-only imports. Report unmatched patterns. |
| get_complexity_metrics | Per callable, start at 1. Add one per if, loop, non-default case, catch, ternary and logical AND, OR or nullish coalescing decision. Count nested callables separately. Return score and branch counts. |
| get_coupling_metrics | Distinct internal importers Ca and imports Ce per module. Count each direction once. Instability Ce / (Ca + Ce), null for isolated modules. Report external dependencies separately. |
| get_cohesion_metrics | Per class, fraction of unordered instance-method pairs sharing a field by symbol identity. Exclude constructors, static and inherited methods. Return numerator and denominator, null score for fewer than two methods. |
| find_unused_symbols | Compiler evidence for locals. Follow symbol references and re-exports from explicit entryPoints and declared package entry points. Exclude public entry-point exports. Report unreferenced export candidates with roots and coverage, including incomplete analysis. |
| find_unused_imports | Report bindings individually. Count type references as uses. Preserve bare side-effect imports. Distinguish wholly and partially unused declarations. |
| find_duplicated_code | Maximal repeated runs of compiler tokens, ignoring whitespace and comments, preserving identifiers and literal values. Return occurrence ranges. minTokens defaults to 50, range 20–500. |
| type_coverage | Count named variable, parameter, property and callable-return sites once. Report total, explicit and inferred top-level any counts and locations. Coverage (total − any) / total, null for zero sites. |
| test_reference_map, test_related_files | One direct static symbol-reference index in both directions. Default to *.test.*, *.spec.* and __tests__ files. Accept custom test globs. Return test, production file, symbol and location. Distinguish import-only relationships. |
| semantic_grep | pattern up to 512 UTF-16 units, optional ignoreCase, files and cap. Match contiguous compiler-derived code ranges excluding comments, string and template text, regex literals and JSX text. Retain embedded expressions. Enforce a two-second scan deadline in a terminable worker thread. Terminate on cancellation or timeout and return an explicit error. |

## Implementation and verification

Verification proposals: known graph edges/cycles and broken siblings; exact named metric examples; unused imported/exported symbol reachability; duplicate near misses; explicit any/implicit any cases; test reference ambiguity; adversarial regex duration in an isolated bounded execution context. Negative fixtures must catch wrong facts rather than merely compare snapshots. New tool implementations need observed failing baseline cases.


## Tracked work and ordering

| Row | Dependencies | Deliverable |
|---|---|---|
| [catalog-s2-module-graph](https://github.com/sight-picture/TSC-Backed-MCP/pull/252) | None | Shipped project_graph and module_dependencies with compiler-neutral facts and project attribution. See [tool surface](../tool-surface.md). |
| [catalog-s2-import-cycles](https://github.com/sight-picture/TSC-Backed-MCP/pull/257) | catalog-s2-module-graph | Shipped find_circular_imports with project-specific cycle groups, type-only opt-in and coverage reporting. See [tool surface](../tool-surface.md). |
| [catalog-s2-layer-rules](https://github.com/sight-picture/TSC-Backed-MCP/pull/261) | catalog-s2-module-graph | Shipped check_layer_violations with ordered Jedi-compatible layers and project-specific coverage. See [tool surface](../tool-surface.md). |
| [catalog-s2-complexity](https://github.com/sight-picture/TSC-Backed-MCP/pull/263) | None | Shipped get_complexity_metrics with per-callable branch counts and first-owner selection. See [tool surface](../tool-surface.md). |
| [catalog-s2-coupling](https://github.com/sight-picture/TSC-Backed-MCP/pull/265) | catalog-s2-module-graph | Shipped get_coupling_metrics for distinct per-project importers, imports and instability. See [tool surface](../tool-surface.md). |
| [catalog-s2-cohesion](https://github.com/sight-picture/TSC-Backed-MCP/pull/267) | None | Shipped get_cohesion_metrics with shared instance field identity and indexed and iterable source handling. See [tool surface](../tool-surface.md). |
| [catalog-s2-unused-symbols](https://github.com/sight-picture/TSC-Backed-MCP/pull/269) | catalog-s2-module-graph | Shipped find_unused_symbols with compiler diagnostics, project-specific export reachability and explicit and package entry points. See [tool surface](../tool-surface.md). |
| [catalog-s2-unused-imports](https://github.com/sight-picture/TSC-Backed-MCP/pull/271) | None | Shipped find_unused_imports with per-binding use, type and side-effect handling, and whole or partial declaration status. See [tool surface](../tool-surface.md). |
| [catalog-s2-duplicate-code](https://github.com/sight-picture/TSC-Backed-MCP/pull/273) | None | Shipped find_duplicated_code. Operator approved workspace-wide maximal groups including overlaps, one spelling per physical source and filter matches with partners. Compare compiler values, preserving JSX, regex, observable tagged raw text and recovered spelling. Cap groups with two locations each plus 500 shared extras and exact omissions. See [tool surface](../tool-surface.md). |
| [catalog-s2-type-coverage](https://github.com/sight-picture/TSC-Backed-MCP/pull/275) | None | Shipped type_coverage. Operator approved declared names and callable returns including signatures and anonymous returns, excluding writes and synthetic sites. Count compiler Any including unresolved types, classify by site annotation, use first owner and one physical source, and limit only any locations. See [tool surface](../tool-surface.md). |
| [catalog-s2-test-references](https://github.com/sight-picture/TSC-Backed-MCP/pull/279) | catalog-s2-module-graph | Shipped test_reference_map and test_related_files. Operator approved symmetric occurrence results grouped by queried endpoint with test-side locations, validated replacement testGlobs, and direct uses including types and computed members with import-only fallback per project and file pair. See [tool surface](../tool-surface.md). |
| [catalog-s2-semantic-grep](../items/catalog-s2-semantic-grep.md) | None | semantic_grep with real enforceable execution bound and compiler-based excluded ranges; comments/literals excluded, expression hits retained, adversarial regex cannot hang host. S1 Out of scope/deferred and review record |

## Validation commands (future execution)

Run from checkout root. First verify node_modules/vitest/vitest.mjs exists; if absent, satisfy [runtime](../runtime.md) installation prerequisites. Do not invoke extensionless npm/npx directly through the machine gate.

- just machine-validate typecheck
- just machine-validate test
- just machine-validate (full ci recipe)
- node C:/Users/daryl/.claude/scripts/validation-gate.mjs -- node node_modules/vitest/vitest.mjs run test/structural test/registration.test.ts

Use existing tests/fixtures before adding new ones; require observed failing baseline and passing corrected behavior for new implementation regressions. Matrix checks use 5.6.3, 5.9.3 and 6.0.3. Preserve first failures; no retry-to-green. Run the relevant checks for each implementation.

## Decisions, prerequisites and questions

| Decision | Reason / rejected alternative |
|---|---|
| Reuse existing compiler/runtime seams | Fewest parts; do not create a second disk writer or copy hash/diff logic |
| Separate mechanisms through dependency rows | Each future PR must be complete; no half-migrated store or silently dropped output |
| Verify behavior at lowest useful level | Named fixture oracles catch wrong results; snapshots alone do not prove semantics |

Each row needs a cold implementation plan with exact files and checks. Escalate any change to the approved contracts.

## Closeout

Verify all linked IDs/dependencies against the live backlog; update only delivered rows and record exact head/test evidence. A docs-only plan PR needs link/marker checks and its required CI gate; no product test claim is implied.

- [ ] backlog: sync ai_docs/backlog.md

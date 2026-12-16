# Backlog remediate addenda

Repo-specific validation facts for the global `~/.claude/prompts/remediate.md` prompt.

Path: `ai_docs/prompts/backlog-sweep-addenda.md`

---

## ci_equivalent

Mirrors `AGENTS.md`'s documented Validation runtime gate (no `lint` script exists in this repo's `package.json`; `build` is not part of the documented gate).

```
ci_equivalent: npm run typecheck && npm test
```

## parallel_safety

All local builds and tests use the shared machine-wide validation gate in `../../AGENTS.md` §Validation runtime. Do not create repository locks or use retired engine lock commands.


```
parallel_safety:
  parallelSafe: false
  reason: Full runs in one checkout share dist/ and version-matrix trees. Use separate owned worktrees for concurrent changes; every local build and test still needs machine-wide admission.
```

## per_edit_compile / per_edit_test

```
per_edit_compile: npx tsc --noEmit -p tsconfig.json
per_edit_test: npx vitest run <touched test files>
```

## fast_cross_cutting_gates

The repo's structural guards (AGENTS.md Validation runtime: ~3s) enforce invariants a scoped test run alone would not catch — the sole writer-to-disk chokepoint, no numeric `SyntaxKind`, tool descriptor shape.

```
fast_cross_cutting_gates:
  any initiative touching src/:
    - npx vitest run test/structural test/registration.test.ts   # sole-writer / no-numeric-SyntaxKind / tool-descriptor-shape guards, ~3s
```

## preferred_read_side_tools

Check repository MCP declarations separately from the tools supplied by the harness. Discover deferred mcp__typescript__* tools and call server_info to verify liveness. For a workspace whose own TypeScript is >=5.6 and <7, call workspace_load with its absolute tsconfig path. After a successful load, prefer the semantic reads below and close the owned workspace when finished. For this repository root (TypeScript 7), an absent server, or a failed probe or load, report the reason and use rg, ast-grep and the workspace compiler as applicable. Never substitute a different compiler.

```
preferred_read_side_tools: [document_symbols, symbol_search, goto_definition, find_references]
```

## hotspot_files

None — no tracked source file reaches the 1000 LOC threshold.

| Measured 2026-09-24 at `ce10f78` (tracked files; `test/fixtures/` + `test/matrix/` excluded) | File | LOC |
|---|---|---|
| Largest production file | `src/host/edit-store.ts` | 405 |
| Largest test file | `test/edit-store.test.ts` | 789 |

Sizes rot as initiatives land. Re-measure before relying on them: `git ls-files 'src/*.ts' 'src/**/*.ts' | xargs wc -l | sort -n | tail -3` (same for `test/`, excluding the two vendored trees).

```
hotspot_files: []
```

## virtually_shared_files

None beyond the global defaults (`ai_docs/backlog.md`, `CHANGELOG.md`, `changelog.d/*`).

```
virtually_shared_files: []
```

## structural_unit

```
structural_unit:
  shape: mcp-tool
  files: ["src/tools/*.ts", "src/tools/catalog.ts", "test/*.test.ts"]
  description: A new/changed MCP tool needs its descriptor module (name + readOnly literal pair, per the structural guard), its SPINE_TOOLS registration in catalog.ts, and a test — one coherent unit.
```

## tool_surface_only

```
tool_surface_only:
  shape: tool-description-edit
  files: ["src/tools/<tool>.ts", "src/tools/catalog.ts"]
  description: Envelope/description/inputSchema-doc-only edits on an already-registered tool, no behavior change beneath the surface.
```

## mandatory_companion_files

None declared.

```
mandatory_companion_files: []
```

## skipCiToken

```
skipCiToken: [skip ci]
```

## hooks (PreToolUse blocks)

None — no `.claude/settings.json` in this repo.

## changelogConvention

`CHANGELOG.md` exists; there is no `changelog.d/`. The orchestrator adds each landed initiative's entry under `## [Unreleased]` directly. Executors write no changelog entry.

```
changelogConvention: direct
```

## selfEditCaveat

```
selfEditCaveat:
```

## worktreeLockRelease

```
worktreeLockRelease:
```

## worktreeSetup

Pure Node/TS server repo, no frontend/gitignored-dependency graft needed — each worktree runs its own `npm install`.

```
# worktreeSetup: (none — no dependency graft needed)
```

## stackHardRules

None declared.

## Optional rule overrides

Inherit the global defaults (Rule 3 = 4 production files, Rule 4 = 3 test files, Rule 5 = 80000 tokens).

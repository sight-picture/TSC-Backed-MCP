# Backlog remediate addenda

Repo-specific facts the global `/backlog-remediate` workflow does not know. Loaded by the orchestrator, the deepener, the executors, and the reviewers at invocation time.

Path: `ai_docs/prompts/backlog-sweep-addenda.md`

---

## ci_equivalent

Mirrors `AGENTS.md`'s documented Validation runtime gate (no `lint` script exists in this repo's `package.json`; `build` is not part of the documented gate).

```
ci_equivalent: npm run typecheck && npm test
```

## parallel_safety

<!-- CI-LOCK-POLICY:BEGIN -->
This is the canonical CI-lock policy. Batch routing uses [`prompts/backlog-remediate-rules.md` § 2](../../prompts/backlog-remediate-rules.md#2-routes), not an orchestrator step number.

- `parallelSafe: false` means any test run shares machine-global state: execution is serial, `exec-args` emits both `ciAggregateLock: true` and `ciScopedLock: true`, and full plus scoped test runs use the repository CI lock.
- `serializeFullCi: true` with `parallelSafe` absent or true leaves execution concurrency unchanged: `exec-args` emits `ciAggregateLock: true` only, full unscoped `ci_equivalent` runs use the lock, and scoped `per_edit_test` / `fast_cross_cutting_gates` runs stay lock-free.
- With neither condition, `exec-args` emits neither lock field and validation stays lock-free.
- Consumers apply the emitted booleans. Lock holders acquire with `bsweep-state.mjs ci-lock-acquire`, release the matching token on every exit path, and treat timeout exit 7 as a blocker.
<!-- CI-LOCK-POLICY:END -->

```
parallel_safety:
  parallelSafe: true
  serializeFullCi: false
  reason: Tests use per-test mkdtempSync fixture dirs (test/file-writer.test.ts, test/apply-failure.test.ts) and forked worker child processes (process-isolated per test); no fixed ports, registry keys, or shared DB found in the suite.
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

No language MCP server (Roslyn/Jedi) applies to this Node/TypeScript repo. Executors default to Grep/Glob.

```
preferred_read_side_tools: []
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

`CHANGELOG.md` exists; there is no `changelog.d/`. The orchestrator adds each landed initiative's entry under `## [Unreleased]` via `bsweep-state.mjs changelog-reconcile`. Executors write no changelog entry.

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

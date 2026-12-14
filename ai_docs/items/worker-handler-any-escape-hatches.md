# worker-handler-any-escape-hatches — Replace `type Ts = any` in worker handlers

**row:** `worker-handler-any-escape-hatches` · **pri:** `Low` · **size:** `M`

## Anchors

- `src/worker/handlers/symbols.ts`
- `src/worker/handlers/hierarchy.ts`
- `src/worker/handlers/structure.ts`
- `src/compiler/project.ts`

## Acceptance

- [ ] The three `type Ts = any;` aliases in the anchored worker handlers are replaced by structural types covering the compiler members each handler actually uses (mirror the existing `RenameLanguageService` structural type), or each carries a comment naming the API that forces `any`.
- [ ] `ProjectHost.getLanguageService()` / `getProgram()` return structural types instead of `any`, so values flowing from them into typed code are checked.
- [ ] `npm run typecheck` passes with no new `any`.

## Evidence

- HEAD `d072491`: `src/worker/handlers/symbols.ts:12`, `hierarchy.ts:18`, `structure.ts:8` are `type Ts = any;`; `src/compiler/project.ts:114` `getLanguageService(): any` and `:144` `getProgram(): any`; `src/compiler/edits.ts:70` `ts: any`. Flagged by the plan-deepener and implementation-reviewer of `compiler-edits-any-escape-hatch` (backlog-remediate 20260924T150322Z), which fixed only `src/compiler/edits.ts`'s `Ls` alias.

## Notes

2026-12-14: correct scope is about 16 files (D6 budget 10), one new type-only module src/compiler/ts-types.ts; the same `any` is also in compiler/project.ts:9, reference-roles.ts, handlers/navigation.ts:101, compiler/diagnostics.ts, diagnostic-report.ts, config-inputs.ts, edits.ts:70. Proof: emitted JS identical with --removeComments plus the full suite.

2026-12-14 replan on main: 17 src, 7 test/config, 1 doc. New module src/compiler/ts-types.ts; cast once in compiler/resolve-typescript.ts; a test-only assignability check against real 5.6/5.9/6.0 types run from vitest (tsc -p test/types) is feasible; writeType/writeSignature go in a separate internal interface. Proof: identical emitted .js with --removeComments.

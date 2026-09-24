# request-scoped-program-sync — Sync each project's program once per request

**row:** `request-scoped-program-sync` · **pri:** `Medium` · **size:** `M`

## Anchors

- `src/compiler/project.ts`
- `src/worker/handlers/diagnostics.ts`
- `src/worker/handlers/navigation.ts`
- `src/worker/context.ts`

## Acceptance

- [ ] One request synchronizes each project's program at most once (e.g. a request-scoped program/version memo on `ProjectHost`, reset per worker request, or loops that take `ls.getProgram()` once and use `program`/checker APIs for the rest).
- [ ] `reportsFor` (project_diagnostics / workspace_diagnostics) no longer pays a full host sync per file.
- [ ] `find_references only:"type-positions"` no longer calls `p.getProgram()` per hit; `hitFactory`/`sourceOf` no longer re-sync per new file.
- [ ] A test counts `getScriptVersion` calls for one multi-file diagnostics request and pins them to O(program files), not O(files x program files).
- [ ] Re-measure TradeWise/frontend: `workspace_diagnostics` within ~1.3x of `tsc --noEmit` (was 2.2x); `find_references only:type-positions` on ApiResult within ~1.3x of the unfiltered call (was 5.3x).

## Evidence

- Every `ProjectHost.getProgram()` / LanguageService call runs synchronizeHostData, which stats every program file via `ScriptVersions.version` (TradeWise: 1368 statSync per sync, ~16 ms). Handlers call it inside loops:
  - `reportsFor` → `ls.getSyntacticDiagnostics(f)` + `getSemanticDiagnostics(f)` per file: TradeWise `workspace_diagnostics` 19.4 s vs `tsc --noEmit` 8.8 s; Firewall-Analyzer 15.3 s / 12.2 s vs 6.4 s; IT-Chat-Bot 5.3 s vs 3.0 s. Warm second pass is not faster (the cost is sync, not checking).
  - `findReferences` keep for `only:"type-positions"` calls `p.getProgram()` per hit: TradeWise ApiResult (527 refs) 8.5 s filtered vs 1.6 s unfiltered.
  - `hitFactory` → `sourceOf` → `owner.getProgram()` per distinct file (ApiResult: ~115 files).
- Distinct from `fanout-refresh-cost` (tsconfig re-read per fan-out) and from `program-reuse-mtime-redirects` (program rebuilt every sync on ND); this row is about how many syncs one request triggers.
- Source: field test 2026-09-24 (bench-sync.mjs: 50 x getSemanticDiagnostics warm = 533 ms / 68400 stats on TradeWise).

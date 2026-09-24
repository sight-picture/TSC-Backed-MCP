# 02 — C1 Tools (raw: `raw/battery*.{txt,json}`, `raw/bigperf.txt` (timings only; response bodies omitted as other-repo source), `raw/readonly.json`)

## Valid-args calls (fixture `oop` unless noted) — all 24 tools answered as documented

| tool | call | result |
|---|---|---|
| workspace_load/list/status/close | abs tsconfig, dir form, repeat (reuse) | ok; repeat returns the same `ws_1`; the dir form resolves |
| document_symbols | `src/shapes.ts`, abs path, `.tsx`, lib `.d.ts` | ok; lib file flagged `queriedFileExternal` |
| find_references | `Base`, `only:writes`, `only:type-positions`, `cap:1` | ok; `total` stays true under the cap (5, omitted 4) |
| goto_definition / goto_type_definition / find_implementations / type_hierarchy / callers_callees / symbol_info / enclosing_symbol | representative positions | ok |
| symbol_search | `Base`; `kinds:[]` = no filter | ok |
| project_diagnostics / workspace_diagnostics / diagnostic_details | TS2322 in `bad.ts` | ok, consistent counts |
| get_syntax_tree | region and whole file | ok |
| rename_preview → rename_apply → revert_last_apply | `outer`→`outerX` | preview wrote nothing; apply changed exactly `src/use.ts`; revert was byte-identical |
| rename_apply (stale) | file edited after preview | `PreconditionDriftError`; no write |
| apply_with_verify | `name`→`bare` (collision) | `reverted:true` + `addedDiagnostics`; tree unchanged |
| apply_with_verify → revert_apply_by_sequence | `greet`→`hail` | applied 2 files; revert by seq restored both |
| readonly profile | rename_apply / revert_last_apply | "Tool … not found" (hidden) |
| multi-project `solution` | refs across `@/` alias; rename across projects | ok, `projects` listed |
| crash | worker killed | next call names the fix ("call workspace_load again"); reload respawns |
| concurrency | 12 parallel find_references | all correct, 94 ms total |
| read idempotency | find_references ×2, project_diagnostics ×2 | byte-identical |

## Error paths — structured and specific (SDK zod `-32602` for schema; worker `[Code]` suffix)

Missing, wrong-type, null, out-of-range and enum violations each name the field. LineOutOfRange, SymbolNotOnLine (lists the tokens on the line), InvalidIdentifier (empty, reserved or not an identifier), UnknownEditId (says consumed vs never issued), cross-workspace editId, TS 7 refusal (TsResolution) and InvalidTsconfig are all specific.

## Defects

| # | severity | call | observed | anchor |
|---|---|---|---|---|
| T1 | Medium | `rename_preview {line:3, text:'export', newName:'zzz'}` | Staged a rename of the function `use` (2 locations). `symbol_info {text:'function'}` → `name:"function"`, type of `use`. `find_references {text:'export'}` → refs of `use`. | `src/core/position.ts:163`, `src/worker/handlers/symbols.ts:72` |
| T2 | Medium | `find_references {…, filter:'writes'}` / `{…, limit:1}` | Unknown keys silently stripped; returned unfiltered, uncapped success | `src/host/server.ts:27` |
| T3 | Medium | `find_references {file:'src/nope.ts'}` | `NoOwnerError … No registered project owns …/src/nope.ts` (does not say the file is missing); `project_diagnostics {files:['src/nope.ts']}` → success with `unchecked:['src/nope.ts']` | `src/worker/context.ts:148`, `src/worker/handlers/diagnostics.ts:178` |
| T4 | Low | `rename_preview {text:'outer', newName:'outer'}` | Staged editId, `totalLocations:1`, empty diff hunk | `src/compiler/edits.ts:71` |
| T5 | Low | `revert_last_apply` with no history; seq 99; killed worker | `Error: Nothing to revert.` / `Error: No applied edit with sequence 99` / `Error: The worker … is not running` — no `[Code]` | `src/host/edit-store.ts:330`, `src/host/edit-store.ts:337`, `src/host/runtime.ts:339` |
| T6 | (tracked) | `find_references {text:'x'×100000}` | 100140 B error echo | row `position-text-echo-unbounded` |
| T7 | (tracked) | `rename_apply` / `apply_with_verify` | absolute `files` and `addedDiagnostics[].file` | row `writer-results-agent-shape` |

## Timing and size — full-size copy (TradeWise frontend, 553 files, TS 6.0.3)

| call | ms | bytes |
|---|---|---|
| workspace_load | 285 | 540 |
| workspace_diagnostics cold / warm | **9459** / 49 | 122 |
| find_references `tradewiseFetch` cap 5000 | 110 | 13736 |
| callers_callees `tradewiseFetch` | 137 | 14795 |
| rename_preview `tradewiseFetch` (13 files, 122 locs) | 105 | 21600 |
| symbol_search `a` cap 5000 | 377 | 112928 |
| get_syntax_tree 1496-line file, depth 20, cap 5000 | 50 | **326123** |

No call is over 30 s. The largest responses are opt-in: the caller raised `cap`/`depth` itself. `get_syntax_tree`'s schema max (cap 5000) allows about 326 KB; noted on row `cap-upper-bound`.

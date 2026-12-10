# 02 — C1 Tools

Captures: `ai_docs/audits/20261205-0003/raw/battery.txt`, `raw/battery2.txt` (fixture, TS 5.9.3), `raw/bigperf-timings.txt` (583-file copy, TS 6.0.3), `raw/c7.txt`, `raw/c7c.txt`. Harness: `harness/*.mjs.txt`.

| area | result |
|---|---|
| valid-args call, every one of the 24 tools | responds and matches its description (battery lines 1-43; `ro rename_preview` works in the readonly profile) |
| missing / wrong-type args | tool failures are `isError` results naming the field, e.g. `Input validation error: … expected string, received undefined at text`; `line` 0, -1, 1.5, `"3"`, `cap` 0, empty `query`, bad enum all refused with the bound named |
| unknown / misspelled args | refused with the valid key list (`InvalidArgument: unknown argument(s) filter for find_references; valid: …`) — the prior `tool-input-unknown-keys` defect is fixed |
| edge inputs | empty / 100 kB / unicode / keyword `text`, traversal file, nonexistent file, directory, line out of range, null, nested object: all specific coded errors (`SymbolNotOnLine` lists the tokens, `FileNotFound`, `InvalidArgument`, `LineOutOfRange`); 100 kB `text` is truncated in the echo (`… (100000 chars)`) — prior `position-text-echo-unbounded` fixed. A keyword `text` no longer retargets (`"export" is a reserved word`) — prior `position-keyword-retarget` fixed |
| structured errors | worker/registry errors carry `[Code]`; host-thrown ones do not: `Error: Nothing to revert.`, `Error: No applied edit with sequence 99`, `Error: The worker for ws_1 is not running` (open row `host-error-codes`, reconfirmed) |
| timing | nothing near 30 s. Cold `workspace_diagnostics` over 583 files 11.8 s, warm 100 ms; `rename_preview` 130 ms; the next-slowest call 1.1 s (`symbol_search` `"a"`, `cap:5000`) |
| response size | defaults ≤ 21.8 kB (`rename_preview`). Only explicit large `cap` passes 25k tokens: `symbol_search "a" cap:5000` 112 kB, `get_syntax_tree depth:20 cap:5000` 326 kB (open row `cap-upper-bound`, reconfirmed) |
| read idempotency | `find_references` and `project_diagnostics` byte-identical on repeat; read phase changed no file (`READ-PHASE CHANGED FILES: []`) |
| mutating tools (preview, then apply on the disposable copy) | preview writes nothing (`PREVIEW CHANGED FILES: []`); `rename_apply` changed exactly the previewed file; a re-used editId is refused with its reason; `revert_last_apply` restored byte-identical; drift refused (`PreconditionDriftError`); `apply_with_verify` on a colliding rename auto-reverted (`reverted:true`, zero files changed) and on a clean rename kept it with an empty `diagnosticsDelta`; `revert_apply_by_sequence` restored byte-identical; `TOTAL vs START: []` |
| same-name rename | `rename_preview {text:"outer", newName:"outer"}` still stages an editId with an empty diff (battery line 92; open row `rename-same-name-noop`, reconfirmed) |
| worker crash / concurrency | killed worker → named error, `workspace_load` respawns; 12 parallel reads all ok in 54 ms |
| multi-workspace | two workspaces loaded and no `workspaceId` → `AmbiguousWorkspace` listing candidates; cross-workspace editId refused |
| version refusal | TS 7.0.2 workspace → `TsResolutionError: typescript supported range is >=5.6.0 <7.0.0; found 7.0.2` (`raw/c7c.txt`); missing typescript → `Run npm install in that project` |
| path confinement | see BP-S-07 in `08_mcp_bpa.md` |
| error-id traceability | no failure/correlation id is returned in errors; stderr stayed empty in every run, so nothing to trace |

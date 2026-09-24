# writer-results-agent-shape — Give writer results the read-tool shape

**row:** `writer-results-agent-shape` · **pri:** `Low` · **size:** `M`

## Anchors

- `src/host/apply.ts`
- `src/tools/rename.ts`
- `src/tools/revert.ts`

## Acceptance

- [ ] `rename_apply`, `apply_with_verify`, `revert_last_apply` and `revert_apply_by_sequence` list `files` workspace-relative (as `rename_preview` does), with external files flagged the same way read tools flag them.
- [ ] `diagnosticsDelta.added/removed` and `apply_with_verify.addedDiagnostics` use the agent-facing diagnostic shape `{file (relative), line, character, code, message}` that `project_diagnostics` returns, so an entry chains straight into `diagnostic_details` (today: absolute `file` + raw `start` offset).
- [ ] Tests pin both shapes.

## Evidence

- Disposable TradeWise copy: `rename_apply` of `tradewiseFetch → twFetch` returned 13 absolute paths (2126 B, ~160 B/path) while the preview's `files[]` for the same edit was relative; revert results repeat the same absolute list.
- `apply_with_verify` of `café → ñandú` (conflicting name) correctly auto-reverted, but reported `addedDiagnostics: [{"file":"C:/…/twc/src/fieldtest/bom.ts","code":2451,"message":"Cannot redeclare block-scoped variable 'ñandú'.","start":35}, …]` — no line/character, so the agent cannot pass it to `diagnostic_details` (which takes `file`+`line`+`code`) without re-running project_diagnostics.
- Related open row: `rename-preview-diff-absolute-paths` (preview diff headers only).
- Source: field test 2026-09-24 (p4.mjs phases A/B).
## Deepener notes (plan 20260924T201124Z_backlog-remediate)

Full stanza fields moved here to keep the plan stanza under the 5120-byte bound. Authoritative for the executor alongside the stanza.

### Diagnosis

Two root causes, both confirmed against live source. (1) Writer tools return the host result raw: `rename_apply` / `apply_with_verify` (`src/tools/rename.ts:136`, `:148`) and `revert_last_apply` / `revert_apply_by_sequence` (`src/tools/revert.ts:12`, `:21`) pass `rt.renameApply` / `rt.renameApplyWithVerify` / `rt.revertLast` / `rt.revertBySequence` (`src/host/runtime.ts:285-309`) straight through. `ApplyResult.files` (`src/host/apply.ts:37`) holds the absolute names from the store (`apply.ts:91`, `:113`, `:132`). Only `rename_preview` relativizes (`rename.ts:86`, `:122` via `relativizer`, `src/tools/shape.ts:17-30`). (2) The delta's diagnostic has no line or character. `Diagnostic` is `{file, code, message, start?}` (`src/core/types.ts:4`), and its one construction site, `collectDiagnostics` (`src/compiler/diagnostics.ts:14-24`), emits only the raw `start` offset. It runs in the worker, which holds `d.file.text`. The host (`apply.ts:62-85`) has only the resulting `Diagnostic[]`, so the line/character conversion belongs in the worker. That matches shape.ts's stated split (`shape.ts:14-15`: the worker holds the text, the host knows the root). The agent-facing positions already exist in `reportFile` (`src/compiler/diagnostic-report.ts:33-58`, `LineIndex.positionAt`, 1-based), and `diagnosticsResult` (`shape.ts:215-237`) returns them to agents. The related row `rename-preview-diff-absolute-paths` is not in `ai_docs/backlog.md` (no match); `relativizeDiffHeaders` (`rename.ts:38-61`) already covers preview diff headers. Nothing to bundle.

### Risks

Fanout probe, shape C (new optional field on `Diagnostic`). Grep found `Diagnostic` imported from `core/types` in 5 production files: `src/compiler/diagnostics.ts`, `src/compiler/edits.ts`, `src/worker/context.ts`, `src/host/apply.ts`, `src/host/edit-store.ts`. `src/core/diagnostics-delta.ts` also uses it. It has exactly one production construction site (`diagnostics.ts:17`). Because the field is optional, no other consumer needs an edit, so fanout = the 5 edited files. `diagnosticsBefore` lives in memory only: `UndoRecord` (`types.ts:6`) persists no diagnostics, so there is no undo-state migration. `removed` entries carry pre-edit positions (computed at preview time), and a later line shift can make them stale; say so in the description. Runtime-level tests (`test/apply-delta.test.ts`, `test/rename.test.ts:301-330`, `test/smoke/worktree-apply.test.ts:195`) call `rt.*` directly and still see absolute paths. That is intended, since shaping is tool-layer only; do not relativize inside `host/apply.ts`. Adjacent bad code, outside this change (flag, do not fix): `apply.ts:77` puts ABSOLUTE `unchecked` paths into the warning string, while every read tool relativizes `unchecked` (`shape.ts:233`). This is a candidate follow-up row. Judgment calls: worker-side vs host-side conversion (worker chosen; the host never has the diagnosed text), optional vs required fields (optional, to avoid test-literal churn), and flat entries vs project_diagnostics's grouped-by-file map (flat, per the Acceptance wording, so an entry passes straight to diagnostic_details). No bundle peers. Anchors were all live.

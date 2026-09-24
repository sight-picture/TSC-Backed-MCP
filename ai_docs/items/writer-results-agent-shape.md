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

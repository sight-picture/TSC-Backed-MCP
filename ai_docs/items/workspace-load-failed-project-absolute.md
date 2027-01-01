# workspace-load-failed-project-absolute — Return failed projects as workspace-relative paths

**row:** `workspace-load-failed-project-absolute` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/host/runtime.ts`

## Acceptance

- [ ] `workspace_load` and `workspace_status` return `failed[].project` relative, like the fan-out tools.

## Evidence

- Pre-existing, I5, P2. src/host/runtime.ts:178 and :207 pass it through absolute. Was an evidence claim in locate-relativizer-followups that PR #191 did not cover. Related, intended and not part of this row: a node_modules junction inside the root that points outside stays external per assertWithinRoot.

## Notes

2026-12-16: L1/pre-existing/P2, existing row. At 81f1e6b, Runtime.load/status forward worker absolute failed[].project (runtime.ts:178,207). Binding S1 grouped read paths are relative, but load/status failure spelling is unspecified; ADR0003 treats MCP calls as supported. D8 operator approval is pending before changing values: D:/project/config/tsconfig.app.json -> config/tsconfig.app.json for root D:/project; outside D:/shared/tsconfig.json remains absolute. Proposed five files: runtime.ts, broken-tsconfig.test.ts, tool-surface.md, ADR0008, CHANGELOG migration; no release cut. No implementation/tests performed. Reviewed plan report: C:/Users/daryl/.codex/worktrees/tsc-rem-20261216/workspace-failed-paths.report.md.

2027-01-01 review at 8d3121e. Approved presentation-only change for contained failed[].project in load and status. Preserve outside absolute paths and raw worker identities. ADR and migration required.

# AI Docs Index
<!-- purpose: Routing index only — task→file map; no narrative body content. -->

Agent-facing documentation for tsc-backed-mcp. Bootstrap order: `../AGENTS.md` → `workflow.md` → `runtime.md`. Use this file to locate every other agent doc by task. (`.github/copilot-instructions.md` and `../CI_POLICY.md` are intentionally not yet present — no Copilot usage; CI policy is documented in `.github/workflows/ci.yml` and `AGENTS.md`.)

## Read by task

| Task | Read first |
|------|------------|
| General repo orientation | `architecture.md`, `backlog.md` |
| Changing a tool, apply/undo, routing or result shapes | `tool-surface.md` |
| Where a feature/domain lives in source | `architecture.md` §Code Map (domain→source path) + §Entry points |
| Build / test / run / lint | `runtime.md` (commands) + `../package.json` scripts |
| Session workflow, PR process, backlog closure | `workflow.md` |
| Open work / deferred items | `backlog.md` |
| Design authority / binding spec | `design/2026-09-21-tsc-mcp-design.md` |
| Future catalog implementation planning | [S2](plans/2026-12-16-s2-analysis-catalog.md), [S3](plans/2026-12-16-s3-language-service-edits.md), [S4](plans/2026-12-16-s4-file-operations.md), [S5](plans/2026-12-16-s5-lifecycle-validation.md) |
| Tool input/output conventions, tool contracts, catalog roadmap | `design/2026-09-23-s1-read-surface-design.md` |

## Top-level anchors

| Document | Purpose |
|----------|---------|
| [architecture.md](architecture.md) | Code Map (domain→source path), entry points, layer rules |
| [backlog.md](backlog.md) | Open work only; **Agent contract** at top; sync after closing rows |
| [workflow.md](workflow.md) | Session workflow, git process, PR conventions, backlog closure |
| [runtime.md](runtime.md) | Build/test/run/lint commands; points at `AGENTS.md` §Validation runtime for gate durations |
| [tool-surface.md](tool-surface.md) | Tools by group and the invariants each keeps (rule → enforcing file), `TS_MCP_*` variables |

## Design & plans

| Document | Purpose |
|----------|---------|
| [design/2026-09-21-tsc-mcp-design.md](design/2026-09-21-tsc-mcp-design.md) | Binding design authority (`AGENTS.md` §Canonical Rule Sources) |
| [design/2026-09-23-s1-read-surface-design.md](design/2026-09-23-s1-read-surface-design.md) | Catalog slice S1: agent-facing read surface conventions, tool contracts, and the S1–S5 roadmap |
| [design/2026-09-24-ts7-lsp-spike.md](design/2026-09-24-ts7-lsp-spike.md) | TS 7 backend spike: `tsc --lsp` vs the LanguageService backend, per-tool diff, go/no-go and sized plan |
| [plans/2026-12-16-project-membership-freshness.md](plans/2026-12-16-project-membership-freshness.md) | Reviewed retained project-membership and freshness design |

## Catalog slice plans

| Document | Purpose |
|---|---|
| [plans/2026-12-16-s2-analysis-catalog.md](plans/2026-12-16-s2-analysis-catalog.md) | S2 — analysis catalog plan; proposed contracts remain operator-gated |
| [plans/2026-12-16-s3-language-service-edits.md](plans/2026-12-16-s3-language-service-edits.md) | S3 — LanguageService edit plan; proposed contracts remain operator-gated |
| [plans/2026-12-16-s4-file-operations.md](plans/2026-12-16-s4-file-operations.md) | S4 — file operations and caller edits plan; proposed contracts remain operator-gated |
| [plans/2026-12-16-s5-lifecycle-validation.md](plans/2026-12-16-s5-lifecycle-validation.md) | S5 — lifecycle evidence and writer validation plan; proposed contracts remain operator-gated |

## Reusable prompts

| Document | Purpose |
|----------|---------|
| [prompts/backlog-sweep-addenda.md](prompts/backlog-sweep-addenda.md) | Repo-specific facts for the `/backlog-remediate` workflow (CI-equivalent command, parallel-safety, tool policy) |

## Related root files

`../AGENTS.md` (bootstrap router), `../CLAUDE.md` (collapsed pointer to `AGENTS.md`).

## Recovered MCP audit — historical evidence

Read [recovery.md](audits/20261205-0003/recovery.md) first; it supersedes conflicting historical conclusions. Original captures and harness text are preserved unchanged.

| Document | Purpose |
|----------|---------|
| [audits/20261205-0003/recovery.md](audits/20261205-0003/recovery.md) | Superseding interpretation, provenance limits and current source review |
| [audits/20261205-0003/01_inventory_mcp.md](audits/20261205-0003/01_inventory_mcp.md) | Historical audit narrative; read recovery.md first |
| [audits/20261205-0003/02_mcp_tools.md](audits/20261205-0003/02_mcp_tools.md) | Historical audit narrative; read recovery.md first |
| [audits/20261205-0003/03_mcp_resources.md](audits/20261205-0003/03_mcp_resources.md) | Historical audit narrative; read recovery.md first |
| [audits/20261205-0003/04_mcp_prompts.md](audits/20261205-0003/04_mcp_prompts.md) | Historical audit narrative; read recovery.md first |
| [audits/20261205-0003/05_mcp_schemas.md](audits/20261205-0003/05_mcp_schemas.md) | Historical audit narrative; read recovery.md first |
| [audits/20261205-0003/06_mcp_manifest.md](audits/20261205-0003/06_mcp_manifest.md) | Historical audit narrative; read recovery.md first |
| [audits/20261205-0003/07_mcp_parity.md](audits/20261205-0003/07_mcp_parity.md) | Historical audit narrative; read recovery.md first |
| [audits/20261205-0003/08_mcp_bpa.md](audits/20261205-0003/08_mcp_bpa.md) | Historical audit narrative; read recovery.md first |
| [audits/20261205-0003/harness/battery.mjs.txt](audits/20261205-0003/harness/battery.mjs.txt) | Historical inert harness text; read recovery.md first |
| [audits/20261205-0003/harness/battery2.mjs.txt](audits/20261205-0003/harness/battery2.mjs.txt) | Historical inert harness text; read recovery.md first |
| [audits/20261205-0003/harness/bigperf.mjs.txt](audits/20261205-0003/harness/bigperf.mjs.txt) | Historical inert harness text; read recovery.md first |
| [audits/20261205-0003/harness/c7.mjs.txt](audits/20261205-0003/harness/c7.mjs.txt) | Historical inert harness text; read recovery.md first |
| [audits/20261205-0003/harness/c7b.mjs.txt](audits/20261205-0003/harness/c7b.mjs.txt) | Historical inert harness text; read recovery.md first |
| [audits/20261205-0003/harness/c7c.mjs.txt](audits/20261205-0003/harness/c7c.mjs.txt) | Historical inert harness text; read recovery.md first |
| [audits/20261205-0003/harness/c7d.mjs.txt](audits/20261205-0003/harness/c7d.mjs.txt) | Historical inert harness text; read recovery.md first |
| [audits/20261205-0003/harness/inventory.mjs.txt](audits/20261205-0003/harness/inventory.mjs.txt) | Historical inert harness text; read recovery.md first |
| [audits/20261205-0003/harness/rpc.mjs.txt](audits/20261205-0003/harness/rpc.mjs.txt) | Historical inert harness text; read recovery.md first |
| [audits/20261205-0003/raw/battery.json](audits/20261205-0003/raw/battery.json) | Historical capture; read recovery.md first |
| [audits/20261205-0003/raw/battery.txt](audits/20261205-0003/raw/battery.txt) | Historical capture; read recovery.md first |
| [audits/20261205-0003/raw/battery2.json](audits/20261205-0003/raw/battery2.json) | Historical capture; read recovery.md first |
| [audits/20261205-0003/raw/battery2.txt](audits/20261205-0003/raw/battery2.txt) | Historical capture; read recovery.md first |
| [audits/20261205-0003/raw/bigperf-timings.txt](audits/20261205-0003/raw/bigperf-timings.txt) | Historical capture; read recovery.md first |
| [audits/20261205-0003/raw/c7.json](audits/20261205-0003/raw/c7.json) | Historical capture; read recovery.md first |
| [audits/20261205-0003/raw/c7.txt](audits/20261205-0003/raw/c7.txt) | Historical capture; read recovery.md first |
| [audits/20261205-0003/raw/c7b.json](audits/20261205-0003/raw/c7b.json) | Historical capture; read recovery.md first |
| [audits/20261205-0003/raw/c7c.txt](audits/20261205-0003/raw/c7c.txt) | Historical capture; read recovery.md first |
| [audits/20261205-0003/raw/c7d.txt](audits/20261205-0003/raw/c7d.txt) | Historical capture; read recovery.md first |
| [audits/20261205-0003/raw/inventory.json](audits/20261205-0003/raw/inventory.json) | Historical capture; read recovery.md first |
| [audits/20261205-0003/raw/inventory.txt](audits/20261205-0003/raw/inventory.txt) | Historical capture; read recovery.md first |
| [audits/20261205-0003/_surfaces.md](audits/20261205-0003/_surfaces.md) | Historical audit narrative; read recovery.md first |
| [Ordinary request cancellation](https://github.com/sight-picture/TSC-Backed-MCP/pull/313) | Worker cancellation at diagnostic checkpoints. See [SDK follow-up](items/mcp-cancel-falsy-request-id.md) for zero and empty IDs. |

## Backlog follow-up detail

| Document | Purpose |
|---|---|
| [items/mcp-cancel-falsy-request-id.md](items/mcp-cancel-falsy-request-id.md) | SDK cancellation guard ignores valid falsy request IDs |

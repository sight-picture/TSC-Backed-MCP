# AI Docs Index
<!-- purpose: Routing index only — task→file map; no narrative body content. -->

Agent-facing documentation for tsc-backed-mcp. Bootstrap order: `../AGENTS.md` → `workflow.md` → `runtime.md`. Use this file to locate every other agent doc by task. (`.github/copilot-instructions.md` and `../CI_POLICY.md` are intentionally not yet present — no Copilot usage; CI policy is documented in `.github/workflows/ci.yml` and `AGENTS.md`.)

## Read by task

| Task | Read first |
|------|------------|
| General repo orientation | `architecture.md`, `backlog.md` |
| Where a feature/domain lives in source | `architecture.md` §Code Map (domain→source path) + §Entry points |
| Build / test / run / lint | `runtime.md` (commands) + `../package.json` scripts |
| Session workflow, PR process, backlog closure | `workflow.md` |
| Open work / deferred items | `backlog.md` |
| Design authority / binding spec | `design/2026-09-21-tsc-mcp-design.md` |
| Tool input/output conventions, tool contracts, catalog roadmap | `design/2026-09-23-s1-read-surface-design.md` |

## Top-level anchors

| Document | Purpose |
|----------|---------|
| [architecture.md](architecture.md) | Code Map (domain→source path), entry points, tool surface |
| [backlog.md](backlog.md) | Open work only; **Agent contract** at top; sync after closing rows |
| [workflow.md](workflow.md) | Session workflow, git process, PR conventions, backlog closure |
| [runtime.md](runtime.md) | Build/test/run/lint commands; points at `AGENTS.md` §Validation runtime for gate durations |

## Design & plans

| Document | Purpose |
|----------|---------|
| [design/2026-09-21-tsc-mcp-design.md](design/2026-09-21-tsc-mcp-design.md) | Binding design authority (`AGENTS.md` §Canonical Rule Sources) |
| [design/2026-09-23-s1-read-surface-design.md](design/2026-09-23-s1-read-surface-design.md) | Catalog slice S1: agent-facing read surface conventions, tool contracts, and the S1–S5 roadmap |
| [design/2026-09-24-ts7-lsp-spike.md](design/2026-09-24-ts7-lsp-spike.md) | TS 7 backend spike: `tsc --lsp` vs the LanguageService backend, per-tool diff, go/no-go and sized plan |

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
| [items/mcp-cancel-ignored.md](items/mcp-cancel-ignored.md) | Recovered open finding; corrected evidence and recovery context |
| [items/mcp-stdin-eof-exit.md](items/mcp-stdin-eof-exit.md) | Recovered open finding; corrected evidence and recovery context |
| [items/mcp-protocol-error-shapes.md](items/mcp-protocol-error-shapes.md) | Recovered open finding; corrected evidence and recovery context |

## Backlog follow-up detail

| Document | Purpose |
|---|---|
| [items/post-merge-build-status.md](items/post-merge-build-status.md) | Automatic rebuild failure status and regression criteria |
| [items/workspace-load-config-read-errors.md](items/workspace-load-config-read-errors.md) | Config read-failure diagnostic split and dependency |

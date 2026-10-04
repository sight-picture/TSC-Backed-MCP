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

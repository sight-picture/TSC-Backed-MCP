# lru-eviction-materialized-projects — cap and evict materialized LanguageServices

**row:** `lru-eviction-materialized-projects` · **pri:** `Low` · **size:** `M`

## Anchors

- `src/compiler/project.ts`
- `src/host/supervisor.ts`
- `src/host/runtime.ts`

## Acceptance

- [ ] A worker that materializes more than the configured cap evicts the least-recently-touched project's LanguageService instead of growing unbounded.
- [ ] A project with a staged `editId` outstanding (per `EditStore`) is never evicted even if it is the oldest.
- [ ] Eviction is exercised by a test that materializes past the cap and asserts the oldest non-pinned project's LanguageService is disposed/recreated on next touch.

## Evidence

- vetted ex-2026-09-21-tsc-mcp-spine §Out of scope (LRU eviction of materialized projects), plan-closeout 2026-09-23 (source retired)
- HEAD `6618b86`: no `evict`/`LRU` logic in `src/host/supervisor.ts`, `src/compiler/project.ts`, or `src/host/runtime.ts` (grep, orchestrator-verified).

## Context

- Design doc `ai_docs/design/2026-09-21-tsc-mcp-design.md` § "Lifecycle, eviction, memory" (lines ~152-158) is the binding spec for this feature. The spine plan (retired 2026-09-23; see git history) explicitly deferred it out of spine scope as "LRU eviction of materialized projects (and its evict-while-editId-outstanding case)."
- Confirmed absent at HEAD `6618b86` via `/plan-closeout` (2026-09-23): no evict/LRU logic in `supervisor.ts`/`project.ts`/`runtime.ts`.

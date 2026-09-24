# worker-max-old-space-size — Apply the designed per-worker heap cap

**row:** `worker-max-old-space-size` · **pri:** `Medium` · **size:** `S`

## Anchors

- `src/host/supervisor.ts`
- `test/supervisor-lifecycle.test.ts`

## Acceptance

- [ ] Each forked worker runs with a documented `--max-old-space-size` (configurable, e.g. an env var with a default), passed via `fork`'s `execArgv`.
- [ ] A test asserts the flag reaches the worker (e.g. the worker reports `v8.getHeapStatistics().heap_size_limit` or `process.execArgv`).
- [ ] `AGENTS.md` / `ai_docs/runtime.md` document the knob.

## Evidence

- Design `ai_docs/design/2026-09-21-tsc-mcp-design.md:158` promises "a documented `--max-old-space-size` per worker"; HEAD `d072491` `src/host/supervisor.ts:68` forks with `fork(workerEntry(), [], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] })` — no `execArgv`. Found by the plan-deepener of `lru-eviction-materialized-projects` (backlog-remediate 20260924T150322Z).
Publish blocker (2026-09-24): raised to Medium; unbounded worker heap on large user repos.

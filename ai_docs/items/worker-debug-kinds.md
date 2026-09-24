# worker-debug-kinds — Keep the boom/crash debug kinds out of the production worker

**row:** `worker-debug-kinds` · **pri:** `Medium` · **size:** `S`

## Anchors

- `src/worker/handlers.ts`

## Acceptance

- [ ] The `boom` (simulated compiler assertion) and `crash` (`process.exit(7)`) request kinds are served only under a test gate (e.g. an env flag the tests set), never by a production worker.
- [ ] The tests that use them (supervisor/runtime crash and TsInternal cases) still pass with the gate set; a test pins that an ungated worker answers UnknownRequest.

## Evidence

- `src/worker/handlers.ts` `handle` serves `boom` and `crash` unconditionally; any host-side caller that forwards a request kind can kill the worker. Predates S1. — S1 final whole-branch review (2026-09-23), minor 1.
Publish blocker (2026-09-24): raised to Medium; must land before the server is published like Roslyn-Backed-MCP.

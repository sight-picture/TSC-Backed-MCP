# read-fanout-project-failures — Isolate compiler errors during multi-project reads

**row:** `read-fanout-project-failures` · **pri:** `Medium` · **size:** `L` · **verified:** `1a561e20b252b207d413934e79ebc888164699cd`

## Anchors

- `src/compiler/project.ts`
- `src/worker/handlers/queries.ts`
- `src/worker/handlers/symbols.ts`
- `src/worker/handlers/hierarchy.ts`
- `src/worker/handlers/diagnostics.ts`
- `src/worker/entry.ts`
- `test/broken-tsconfig.test.ts`

## Acceptance

- [ ] Inject a compiler exception during membership discovery and during a read of one project in a two-project workspace. Preserve healthy sibling results and report the throwing config, code and message in failed. Discard partial hits from that project.
- [ ] Cover affected read fan-outs with the same failure mechanism. Preserve owner-only failures, all-project failure and existing broken-config handling. Keep writers outside this change.

## Evidence

- L1, pre-existing, P1, I5. A compiler exception in a sibling aborts an entire read. S1 partial results require healthy answers and attributed failures.
- `src/worker/handlers/queries.ts:76` calls projectsSeeing, which invokes getProgram for every project in `src/compiler/project.ts:248`. The symbol search loop in `src/worker/handlers/symbols.ts:153` calls getNavigateToItems directly. Neither isolates a thrown exception. The request-level catch in `src/worker/entry.ts:23` sends an error instead of the accumulated results.

## Context

S2 module graph planning, 2026-12-26. Source evidence only. Reproduce before implementation. Check hierarchy and diagnostics for the same mechanism. Broken-config fixtures cover a different failure path.

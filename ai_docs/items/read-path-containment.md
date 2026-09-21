# read-path-containment — Contain the read tools to the workspace root

**row:** `read-path-containment` · **pri:** `Medium` · **size:** `M`

## Anchors

- `src/worker/handlers.ts`
- `src/host/runtime.ts`
- `test/runtime.test.ts`

## Acceptance

- [ ] Reads of files outside the workspace rootDir are refused or explicitly flagged as external, with a decision recorded for monorepo leaf configs that legitimately include a sibling
- [ ] Read and write paths use the same containment rule

## Evidence

- Probed: with include ../shared the read tools answered for files outside rootDir; only FileWriter runs assertWithinRoot. — inline-phase review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.

## Context

Design presents containment as a server-wide property. Monorepo leaf configs referencing siblings are legitimate — decide external-but-readable vs refused.

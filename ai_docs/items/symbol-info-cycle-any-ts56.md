# symbol-info-cycle-any-ts56 — BLOCKED: TS5.6 preservation design/compiler prerequisite

**row:** `symbol-info-cycle-any-ts56` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/worker/handlers/symbols.ts`
- `test/matrix/symbol-info-types.test.ts`
- `docs/adr/0007-bounded-symbol-info-types.md`

## Acceptance

- [ ] A recursive inferred type in a TypeScript5.6 workspace with noErrorTruncation is not rendered as false any; preserve current TRUE-option ordinary type detail below4000 units, legitimate any, cap/marker/surrogate policy and signature behavior.

## Evidence

L2; pre-existing; P2; I5. Current symbols.ts type writer reaches real TS5.6.3 writeType, whose noErrorTruncation option forces NoTruncation. Existing matrix SOURCE rec/chain/obj/obj2 reproduces false recursive any; signature writer does not force that option. Gated clean-base compiler probes generated this session (source blob unchanged through69dcda5), not a handler/full-suite claim.

Plain public typeToTypeNode without NoTruncation fixes four recursive shapes but loses correct ordinary TRUE-option members below the existing cap:40-member type528→259 units, ordinary object513→257, expanded union541→257. TS5.6 typescript.js:54158-54164 couples option/flag;54384-54386 budget;55183-55192 placeholder. Public declaration6150 has no separate budget. Source/log reviewed independently in symbol-cycle.replan-review.md; raw retained under C:/Users/daryl/.codex/scratch/tsc-rem-20261216/symbol-cycle-replan/preservation.log.

## Context

BLOCKED implementation: no complete preservation route established. A compiler-level budget/placeholder backport is a plausible widened prerequisite; this is not proof every local solution is impossible. Workspace-owned TypeScript is the explicit guarantee; do not invent a verbatim unmodified-compiler policy. Compiler rewriting/fork substitution or a replacement renderer needs its own reviewed scope/dependency/mechanism decision. No reduced-member policy, metadata/string heuristic or compiler-option mutation is approved.

Private Debug.fail alone is reversible use of the existing dependency and does not require D8; the earlier private-API approval hold was rejected. V3 adds no blocker to ordinary renderer correction, but no complete correct local algorithm is approved. Re-derive size/files and obtain fresh cold plan before implementation. No product change from rejected plans.

## Notes

2027-01-01 review at 8d3121e. TS5.6.3 typescript.js:54158,54386,55183 still couples NoTruncation to detail budget and recursive any. No preservation-safe independent option found. Avoid mutating compiler settings or replacing the workspace compiler.

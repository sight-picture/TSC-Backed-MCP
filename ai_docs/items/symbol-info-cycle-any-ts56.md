# symbol-info-cycle-any-ts56 — Do not render recursive types as any on TS 5.6

**row:** `symbol-info-cycle-any-ts56` · **pri:** `Low` · **size:** `S` · **verified:** `02d18a332b7cfff9182c40050af42cfb96697571`

## Anchors

- `src/worker/handlers/symbols.ts`

## Acceptance

- [ ] A recursive inferred type in a TypeScript 5.6 workspace with noErrorTruncation is not rendered as `any`.

## Evidence

- Pre-existing, I5, P2, L2. Reproduced by running TypeScript 5.6.3: `typeToString` renders a self reference as `any` when the workspace sets noErrorTruncation.

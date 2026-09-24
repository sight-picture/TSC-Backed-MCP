# publish-ts7-strategy — Decide the TypeScript 7 strategy before publishing

**row:** `publish-ts7-strategy` · **pri:** `Medium` · **size:** `S`

## Anchors

- `src/compiler/resolve-typescript.ts`
- `README.md`
- `ai_docs/design/2026-09-21-tsc-mcp-design.md`

## Acceptance

- [ ] An operator-approved decision record in `ai_docs/design/` states how the published server treats TypeScript 7 (native compiler, no JavaScript LanguageService API): e.g. (a) documented unsupported with the current clear refusal, (b) a planned second backend, or (c) waiting on an upstream API, with the trigger to revisit.
- [ ] `README.md` states the supported TypeScript range and the TS 7 position in one place a new user reads before installing.

## Evidence

- HEAD `532d9cb`: `src/compiler/resolve-typescript.ts` refuses `typescript` >= 7.0.0 by version ceiling (tested by `test/resolve-typescript.test.ts` "refuses typescript 7.0.2 via the version ceiling"); README "Its own compiler" bullet: supported `>=5.6.0 <7.0.0`. This repo's own devDependency is already `typescript ^7.0.2`, so published users on TS 7 projects get a refusal. Operator decision 2026-09-24: internal use during testing, then publish like Roslyn-Backed-MCP.

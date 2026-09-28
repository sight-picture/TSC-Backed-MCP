# matrix-install-typed-import — Type the imports of test/matrix/install.mjs instead of suppressing them

**row:** `matrix-install-typed-import` · **pri:** `Medium` · **size:** `S`

## Anchors

- `tsconfig.test.json`
- `test/setup/global-build.ts:4`
- `test/packaging.test.ts:5`

## Acceptance

- [ ] `tsconfig.test.json` enables `allowJs`, so `npm run typecheck` types `test/matrix/install.mjs` from the script itself. Do not hand-write an `install.d.mts`: it would be a second copy of the script's export surface, free to drift.
- [ ] The `@ts-expect-error` directives on the imports at `test/setup/global-build.ts:4` and `test/packaging.test.ts:5` go. Once the script is typed, `npm run typecheck` reports both as TS2578 (unused directive).
- [ ] `test/packaging.test.ts:75` passes `runNpm`'s result to `JSON.parse`. Typed from the script, that result infers as a `Buffer` (TS2345), though `encoding: 'utf8'` makes it a string at runtime; the call site converts it to a string. The `VERSIONS as string[]` cast at `test/setup/global-build.ts:59` becomes redundant and goes.
- [ ] `npm run typecheck` and `npx vitest run` pass.

## Evidence

- `test/setup/global-build.ts:4` and `test/packaging.test.ts:5` import from `test/matrix/install.mjs` under `// @ts-expect-error -- plain .mjs script without a declaration file`. `tsconfig.test.json` has no `allowJs`, so without the directive the import fails TS7016 (implicit `any`).
- Probe, 2026-09-28: `tsc -p` (TypeScript 7.0.2) over a config extending `tsconfig.test.json` with `allowJs: true` accepted a directive-free `import { VERSIONS } from '…/test/matrix/install.mjs'`. It reported exactly three errors: TS2578 at `test/setup/global-build.ts:4` and `test/packaging.test.ts:5`, and TS2345 at `test/packaging.test.ts:75`. Without `allowJs` the same import failed TS7016.
- Source: second cold review of PR #127, bad-code sighting (b).

## Context

- Unblocked. `matrix-versions-single-source` depends on it: without a typed import, its re-export would need a third suppression.
- Size S: one config file and two test files, all forced together by the type-checker (TS2578 on each directive once the script is typed).

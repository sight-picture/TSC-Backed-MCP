# matrix-versions-single-source — Give the version matrix one VERSIONS list

**row:** `matrix-versions-single-source` · **pri:** `Medium` · **size:** `S` · **deps:** `matrix-install-typed-import`

## Anchors

- `test/helpers/matrix.ts:4`

## Acceptance

- [ ] `test/helpers/matrix.ts` re-exports `VERSIONS` from `test/matrix/install.mjs` instead of repeating the literal. The installer (`install.mjs:61`), the global setup's scratch purge (`test/setup/global-build.ts:59`) and both suites (`test/matrix/versions.test.ts:23`, `test/matrix/read-surface.test.ts:48`) then iterate one list.
- [ ] `npm run typecheck` and `npx vitest run` pass.

## Evidence

- `test/helpers/matrix.ts:4` (`['5.6.3', '5.9.3', '6.0.3'] as const`) repeats `test/matrix/install.mjs:9`. The installer and the scratch purge read the installer's copy; both suites read the helper's (`versions.test.ts:10`, `read-surface.test.ts:11`). A version added only to the installer is installed and purged but never tested, and nothing fails. A version added only to the helper fails the suites on a missing tree.
- Source: second cold review of PR #127, bad-code sighting (a). Until now only `ts7-matrix-tree` fixed it, five TS 7 rows deep, but the trap is live for any 5.x or 6.x bump.

## Context

- Depends on `matrix-install-typed-import`, so the re-export needs no suppression. `ts7-matrix-tree` depends on this row and adds 7.x to the one list.

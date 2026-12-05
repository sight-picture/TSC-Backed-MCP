# ts7-matrix-tree — Run the version-matrix suites on a TypeScript 7 tree

**row:** `ts7-matrix-tree` · **pri:** `High` · **size:** `L` · **deps:** `ts7-version-dispatch, matrix-versions-single-source`

## Anchors

- `test/matrix/install.mjs:9`
- `test/tool-contracts.ts`
- `test/matrix/read-surface.test.ts:48-107`
- `test/matrix/versions.test.ts:23-101`
- `test/fixtures/package.json:4`

## Acceptance

- [ ] A 7.x version (the repo root's `7.0.2`, or the current 7.x) joins `VERSIONS` in `test/matrix/install.mjs:9`, which is the single list once `matrix-versions-single-source` lands. Every tree the installer adds is then a tree both suites iterate and the global setup purges.
- [ ] Every `CONTRACTS` row in `test/tool-contracts.ts` declares its TS 7 expectation, and `read-surface.test.ts` asserts it on the TS 7 tree. The expectation is one of: the same check; a TS-7 check that names the degradation (for example hits without `w` marks, or a field the LSP handlers cannot supply); or the backend-unsupported error, asserting the code and that the message names `ts7-unstable-gaps`. Re-derive each against the LSP handlers present when implementing. At `ts7-version-dispatch` the unsupported rows are `only: 'writes'` (`:92-103`), both `type_hierarchy` rows (`:133-154`), the four `symbol_info` rows (`:220-275`) and the three `get_syntax_tree` rows (`:324-363`). The table header (`:23-26`) states the per-backend rule instead of "every supported compiler".
- [ ] The per-tool pins that `ts7-version-dispatch` put in the TS 7 block of `versions.test.ts` move into the table as TS 7 expectations rather than being asserted twice. The table gains the rows those pins need and lacks today: plain `find_references` (the write-classification statement on TS 7) and `only: 'type-positions'`, each with a check on every tree. That block keeps the repo-root load, its `find_references` hits and the test that a kind no tool declares answers `UnknownRequest`.
- [ ] The two tests outside the table in `read-surface.test.ts`. The SyntaxKind-names test (`:82-92`) reads `SyntaxKind` through `resolveTypeScript(tree).ts`, and the TS 7 package no longer exports the JS compiler API. So it runs on the LanguageService-backed trees through an explicit backend filter that states that reason, not a silent skip. The spelling-fix test (`:94-107`) runs on every tree. On TS 7 it asserts the fix that `ts7-read-tools` maps from `textDocument/codeAction`, or that row's stated degradation; it never pins an empty `fixes` list as "no fixes".
- [ ] `versions.test.ts`'s per-version tests (`:23-93`) run on the TS 7 tree too. Two checks build a LanguageService through the JS API: `buildProjects(resolveTypeScript(dir).ts, …)` at `:77-80` and `:88-91`. Both move to a backend-neutral route, such as `project_diagnostics` through the `Runtime`. The rename round trip and the `@/*` alias are then proven on TS 7, not skipped. The `NOT_TABLE_DRIVEN` reasons at `read-surface.test.ts:25` and `:27` cite this suite, so they then hold on every tree.
- [ ] Two comments still say the version ceiling refuses the repo root's TypeScript 7: `test/matrix/install.mjs:41-42` and the `description` in `test/fixtures/package.json:4`. Both instead say why fixture workspaces keep their own TypeScript: it pins them to 5.9.3 on the LanguageService backend.
- [ ] `npm run matrix:install` installs the TS 7 tree idempotently. The full `npx vitest run` passes with it installed.

## Evidence

- Second cold review of `ts7-version-dispatch`, 2026-09-28: that row asked for per-tool tests in "the matrix read-surface suite on the TS 7 tree" but anchored only `test/matrix/install.mjs:9`. Both suites iterate `VERSIONS` from `test/helpers/matrix.ts:4` (`versions.test.ts:10`, `read-surface.test.ts:11`), and that list is a literal copy of the installer's. Adding 7.x to the anchored list alone installs a tree that no suite runs.
- `read-surface.test.ts:64-80` runs the `CONTRACTS` table, whose header (`tool-contracts.ts:23-26`) says every row holds on every supported compiler. Its `type_hierarchy`, `symbol_info`, `get_syntax_tree` and `only: 'writes'` rows are success rows, and `ts7-version-dispatch` makes those tools return the backend-unsupported error on TS 7.
- TS 7 removed the JS compiler API (`src/compiler/resolve-typescript.ts:6-11`; `ai_docs/design/2026-09-24-ts7-lsp-spike.md` § TypeScript 7 support decision). `read-surface.test.ts:83` and `versions.test.ts:77` and `:88-89` call it directly.
- Third cold review, 2026-09-28: the `VERSIONS` duplication is a live trap for any 5.x or 6.x bump, not only for TypeScript 7. Its fix moved to the unblocked row `matrix-versions-single-source`, which this row depends on, and `test/helpers/matrix.ts` left the Anchors. `ts7-version-dispatch` makes `test/matrix/install.mjs:41-42` and `test/fixtures/package.json:4` false, since both say the ceiling refuses the root's TypeScript 7. This row already edits the installer, so it corrects both.

## Context

- Depends on `ts7-version-dispatch`: a TS 7 tree is refused until it lands. `ts7-unstable-gaps` turns this row's unsupported expectations into success checks for each tool it fills. Decision: `docs/adr/0001-typescript-7-support.md`.
- Size `L` (0 production / 5 test files), kept whole; do not split it. Forcing shape `gate-forced-companion`: once the single `VERSIONS` source lists a 7.x version, `describe.each(VERSIONS)` runs every per-version test on it (`versions.test.ts:23`, `read-surface.test.ts:48`). vitest then fails each test file above that lacks TS 7 handling. The `test/helpers/matrix.ts` change is `defect-forced`: without it the TS 7 tree installs but no suite runs it (see Evidence).
- 2026-09-28 (third cold review): this supersedes Context's last two sentences. The row now depends on `matrix-versions-single-source` as well as `ts7-version-dispatch`, and the `test/helpers/matrix.ts` change (the defect-forced companion) moved there. Size stays L, 0 production / 5 test files: `test/helpers/matrix.ts:4` left the Anchors and `test/fixtures/package.json:4` joined. The `gate-forced-companion` shape covers the installer, `test/tool-contracts.ts` and both suites. The two comment corrections are not forced; they are here because `ts7-version-dispatch` falsifies them and this row already edits the installer.

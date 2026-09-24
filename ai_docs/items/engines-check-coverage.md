# engines-check-coverage — Test the Node engines check's refusal branches and sync the lockfile

**row:** `engines-check-coverage` · **pri:** `Low` · **size:** `S`

## Anchors

- `test/setup/global-build.ts`
- `package-lock.json`

## Acceptance

- [ ] A vitest case drives `assertSupportedNode` with a below-floor version, an at-floor version and a non-`>=<major>` engines string, and asserts throw/no-throw and the error text
- [ ] The lockfile root package entry (`packages[""]`) carries the same `engines` range as the manifest

## Evidence

- `test/setup/global-build.ts:7` `export function assertSupportedNode(nodeVersion: string, enginesNode: unknown): void {` has two `throw` branches (`:10`, `:14`); its only caller is `:29` `assertSupportedNode(process.versions.node, pkg.engines?.node);`, which always takes the success path. `grep -rn assertSupportedNode test src` finds no other reference.
- `package-lock.json:7-12` `packages[""]` lists name/version/license/dependencies but no `engines`, while `package.json:7` declares one — the next `npm install` rewrites the lockfile with an unrelated diff. — implementation-reviewer on PR #46, backlog-remediate run 20260924T034007Z

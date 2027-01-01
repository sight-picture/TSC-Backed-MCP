# publish-release-tooling — Release workflow and version tooling

**row:** `publish-release-tooling` · **pri:** `Low` · **size:** `M` · **deps:** `publish-plugin-packaging`

## Anchors

- (new) `.github/workflows/publish-npm.yml`
- (new) `.claude/skills/release-cut/SKILL.md`
- `package.json`
- `CHANGELOG.md`

## Acceptance

- [ ] A tag-triggered `.github/workflows/publish-npm.yml` builds, runs the gate, and publishes to npm (token from a repo secret, never committed), mirroring Roslyn-Backed-MCP's `publish-nuget.yml`.
- [ ] Repo-local release skills adapted from Roslyn-Backed-MCP (`release-cut`, `bump`, `publish-preflight`) cut a version: bump `package.json` and the plugin manifests in lockstep, promote `## [Unreleased]` in `CHANGELOG.md`, and preflight-check the pack.
- [ ] A version mismatch between `package.json` and the plugin manifests fails preflight.

## Evidence

- HEAD `532d9cb`: `.github/workflows/` has only `ci.yml`; no release skills under `.claude/`. Roslyn-Backed-MCP has `.github/workflows/publish-nuget.yml` and `.claude/skills/{release-cut,bump,publish-preflight,promote-tier,update}`. Depends on `publish-plugin-packaging`.
backlog-remediate 20260924T201124Z: SERVER_VERSION is hardcoded at src/tools/server-info.ts:4 (a second copy of the package version, guarded only by test/packaging.test.ts lockstep); derive it from package.json. .claude-plugin/marketplace.json metadata.version is 1.0.0 while every other version is 0.1.0 and the lockstep test does not cover it.

## Notes

2026-12-25 remediation: not worked. Acceptance needs a tag-triggered npm publish with a repository secret; the repo is internal while testing (operator, 2026-09-24) and no publish decision or token exists, so the workflow cannot be run or verified.

2027-01-01 review at 8d3121e. Operator confirms publication on hold. Do not provision credentials or authorize public publishing.

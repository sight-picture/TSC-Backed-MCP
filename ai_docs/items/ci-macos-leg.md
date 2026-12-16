# ci-macos-leg — Add macOS to the CI matrix

**row:** `ci-macos-leg` · **pri:** `Low` · **size:** `S`

## Anchors

- `.github/workflows/ci.yml`

## Acceptance

- [ ] The `test` matrix includes `macos-latest` alongside `windows-latest` and `ubuntu-latest`, and the required `gate` job accounts for it.
- [ ] The suite passes on macOS (path case-sensitivity and realpath behavior differ from Windows; fix or document any failure).

## Evidence

- HEAD `532d9cb`: `.github/workflows/ci.yml:65` `os: [windows-latest, ubuntu-latest]`. Published users will include macOS; path handling (`src/core/paths.ts`) is exercised only on Windows and Linux today.

## Notes

2026-12-16: PR228 parked draft at reviewed head22ea7df979afa619e3a2f3a80b50b2908a00c6fc. Hosted run49777643171 Windows/Linux passed; macOS had1471passed/2failed/21skipped (368.92s): lexical /var versus canonical /private/var test oracle; EROFS filesystem-root resolver fixture. Two independent Small prerequisites are tracked separately above. Original platform/event change remains four files and cannot close until fixed-head three-platform/gate and actual merged-main workflow_dispatch succeed. After prerequisite closure remove this temporary BLOCKED cell while preserving original platform acceptance.

2026-12-16: prerequisite fixes shipped in PR230 at reviewed headc2a45762189d18c7dd166ee46b99a584b8da1e84, merged1ec98c9d00cc39b1a04c4e6ef2aa28525209ac71. Independent cold implementation PASS per row/combined; local full75files1484passed13skipped; exact-head hosted Windows/Linux and gate success run49782177151. Fixture dependencies are now satisfied; temporary BLOCKED cell removed. This is not actual Darwin completion: parentPR228 must integrate currentmain, revalidate all three platforms/gate and run actual merged-main workflow_dispatch before either CI row closes.

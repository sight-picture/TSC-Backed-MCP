# ci-macos-leg — Add macOS to the CI matrix

**row:** `ci-macos-leg` · **pri:** `Low` · **size:** `S`

## Anchors

- `.github/workflows/ci.yml`

## Acceptance

- [ ] The `test` matrix includes `macos-latest` alongside `windows-latest` and `ubuntu-latest`, and the required `gate` job accounts for it.
- [ ] The suite passes on macOS (path case-sensitivity and realpath behavior differ from Windows; fix or document any failure).

## Evidence

- HEAD `532d9cb`: `.github/workflows/ci.yml:65` `os: [windows-latest, ubuntu-latest]`. Published users will include macOS; path handling (`src/core/paths.ts`) is exercised only on Windows and Linux today.

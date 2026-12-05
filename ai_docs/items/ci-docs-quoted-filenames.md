# ci-docs-quoted-filenames — Classify quoted Markdown filenames correctly

**row:** `ci-docs-quoted-filenames` · **pri:** `Low` · **size:** `S` · **verified:** `5b20738ed9f1514ec936f1966d773676682dd0ab`

## Anchors

- `.github/workflows/ci.yml:45-46`

## Acceptance

- [ ] Classify raw changed path records so valid Unicode Markdown paths qualify for the docs-only lane when the complete diff qualifies.
- [ ] Verify a Unicode Markdown-only diff, a mixed diff, and the full-matrix fallback when classification cannot be proved.

## Evidence

- Pre-existing, L2, P2, I5. A valid filename such as `guide-é.md` can be C-quoted by Git. The suffix predicate tests the printed line and runs the Windows and Ubuntu matrix for an otherwise docs-only diff.
- The exact name-only command and suffix test were reproduced in a scratch Git repository during independent review of `docs-only-gate-guidance`.

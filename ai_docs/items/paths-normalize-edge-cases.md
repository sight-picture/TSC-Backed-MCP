# paths-normalize-edge-cases — Fix normalizePath edge cases

**row:** `paths-normalize-edge-cases` · **pri:** `Low` · **size:** `M`

## Anchors

- `src/core/paths.ts`
- `src/core/workspace-registry.ts`
- `test/paths.test.ts`

## Acceptance

- [ ] UNC paths round-trip; drive-root inputs stay absolute; rootDir of a drive-root tsconfig is the drive root with a trailing slash

## Evidence

- posix.normalize collapses a leading double slash and eats drive-relative segments; assertWithinRoot still refuses, but the contract of the single path primitive is untrue for these inputs. — whole-branch review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.

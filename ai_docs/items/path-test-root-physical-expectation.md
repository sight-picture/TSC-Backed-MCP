# path-test-root-physical-expectation — Use the physical exact-root test oracle

**row:** `path-test-root-physical-expectation` · **pri:** `Low` · **size:** `S`

## Anchors
- test/paths.test.ts:222
- src/core/paths.ts:172

## Acceptance
- [ ] The existing exact-root case covers direct and deterministically aliased spelling, fails with the old lexical oracle, and passes with independent native physical expectation; exact casing, containment and fixture cleanup remain checked.

## Evidence
L0; origin pre-existing; P1; I4. On macOS /var aliases /private/var: the assertion at test/paths.test.ts:228 rejects the correct physical result, failing the full CI suite. src/core/paths.ts realpaths root/candidate and returns normalized physical candidate. Saved PR228 run49777643171 failed-log lines679–691 show expected /var versus received /private/var. Fresh base e3f94eb source confirms lexical/lowercased oracle. Same-mechanism sweep: sole normalizePath(root) equality here; existing native expectations :177,:194,:447 already physical.

## Context
Independent Small prerequisite to ci-macos-leg. No production change, new module/API or threshold change. Use existing realpath seam with independent native oracle; protect all post-allocation setup with finally and reset seam. Preserve direct case. Local deterministic alias proof plus native junction witness; real Darwin integration belongs to parent macOS CI.

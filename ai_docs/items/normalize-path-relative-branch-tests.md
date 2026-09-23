# normalize-path-relative-branch-tests — Pin normalizePath relative and drive-relative branches

**row:** `normalize-path-relative-branch-tests` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/core/paths.ts`
- `test/paths.test.ts`

## Acceptance

- [ ] `test/paths.test.ts` covers `normalizePath`'s relative and drive-relative branches: `C:foo/../../bar`, a bare `C:`, the empty string, and a plain relative path, plus `parentDir` on a drive-relative input
- [ ] The opaque `if (norm === '') norm = posix.normalize(slashed);` fallback is replaced by the `'.'` it always produces, and the twice-spelled rooted-ness predicate is hoisted into `splitRoot`'s return

## Evidence

- `src/core/paths.ts:49-52` carries the drive-relative no-clamp branch that the doc comment at `:21-23` explicitly calls out as deliberate, yet no test exercises it; the `norm === ''` fallback at `:52` is reachable only for the empty string, where `posix.normalize('')` is always `'.'`. The rooted-ness predicate `prefix === '' || !prefix.endsWith('/')` is spelled verbatim at `:49` and `:71`. — implementation-reviewer on PR #23, backlog-remediate run 20260923T032216Z

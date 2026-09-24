| Field | Content |
|---|---|
| Route | direct |
| Diagnosis | Confirmed at HEAD `e387a04` (`src/core/paths.ts`): the relative / drive-relative branch is `:49-52`; its no-clamp behavior is documented as deliberate at `:21-23`; the `if (norm === '') norm = posix.normalize(slashed);` fallback at `:52` is reachable only for `p === ''` (prefix `''`, rest `''`), where `posix.normalize('')` is always `'.'`. The rooted-ness predicate `prefix === '' \|\| !prefix.endsWith('/')` is spelled verbatim at `:49` and `:71`. `test/paths.test.ts:28-76` covers only rooted inputs. |
| Approach | Acceptance (verbatim): "`test/paths.test.ts` covers `normalizePath`'s relative and drive-relative branches: `C:foo/../../bar`, a bare `C:`, the empty string, and a plain relative path, plus `parentDir` on a drive-relative input" · "The opaque `if (norm === '') norm = posix.normalize(slashed);` fallback is replaced by the `'.'` it always produces, and the twice-spelled rooted-ness predicate is hoisted into `splitRoot`'s return". Implementation: `splitRoot` returns `{ prefix, rest, rooted }` with `rooted = prefix !== '' && prefix.endsWith('/')`; `normalizePath` and `parentDir` branch on `rooted`; the empty-string fallback becomes an explicit `'.'` with a one-line comment. Pin current outputs first (write the tests before the refactor, confirm green, then refactor and confirm unchanged): `normalizePath('C:foo/../../bar')` (expected `C:../bar` — no clamp; verify actual), `normalizePath('C:')`, `normalizePath('')` → `'.'`, `normalizePath('a/./b/../c')` → `'a/c'`, `normalizePath('c:foo')` drive-letter uppercasing, and `parentDir('C:foo/bar.json')`. |
| Scope | Production 1 (`src/core/paths.ts`); test 1 (`test/paths.test.ts`). Behavior-preserving refactor + tests. |
| Tool policy | edit-only |
| Estimated context cost | 15000 |
| Risks | `pathKey` is THE identity key for every path comparison; any output change is a regression — tests are written against current behavior before the refactor. `splitRoot` is module-private (probe: `rg "splitRoot" src` → only paths.ts), so the return-shape change has 0 ripple. Adjacent (flag only, not in scope): `assertWithinRoot` throws a bare `Error('Workspace root failed to resolve…')` (`:170`). |
| Validation | `npx vitest run test/paths.test.ts`; `npx tsc --noEmit -p tsconfig.json`; fast gate `npx vitest run test/structural test/registration.test.ts`; `npm run typecheck && npm test`. |
| Performance review | N/A — no behavior change. |
| CHANGELOG category | Changed |
| CHANGELOG entry (draft) | `normalizePath`'s relative and drive-relative branches are pinned by tests, and its rooted-ness check is computed once in `splitRoot`. |
| Backlog sync | Close rows: [normalize-path-relative-branch-tests]. |

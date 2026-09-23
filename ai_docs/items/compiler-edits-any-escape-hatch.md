# compiler-edits-any-escape-hatch — Replace `type Ls = any` in compiler/edits

**row:** `compiler-edits-any-escape-hatch` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/compiler/edits.ts`

## Acceptance

- [ ] `Ls` is a real type (the LanguageService surface actually used) rather than `any`, or the `any` carries a comment naming the specific TypeScript API that forces it

## Evidence

- `src/compiler/edits.ts:8` is `type Ls = any;` in a repository whose entire gate is `tsc --noEmit` under `strict`. An unexplained `any` alias in the module that builds every rename edit silently disables that gate across the file's LanguageService calls. — plan-deepener, backlog-remediate run 20260923T032216Z

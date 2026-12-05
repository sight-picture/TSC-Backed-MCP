# lexer-jsx-child-token-positions — Exclude JSX child prose from code positions

**row:** `lexer-jsx-child-token-positions` · **pri:** `Low` · **size:** `M` · **verified:** `6d13258e0c4121636a2be06bedb3d2ed0f688e48`

## Anchors

- `src/core/position.ts`
- `src/worker/context.ts`
- `src/worker/handlers/navigation.ts`
- `src/worker/handlers/symbols.ts`
- `test/position.test.ts`

## Acceptance

- [ ] In valid TSX, a default position query for an identifier that occurs first as JSX child prose addresses its actual code occurrence.
- [ ] Preserve addressability in JSX expression braces, nested expressions and attributes, and preserve existing behavior in plain TypeScript.
- [ ] Compare all three worker token-scan entry points so query and returned occurrence numbering agree.

## Evidence

- L1, pre-existing, P2, I5. Normal stdio on merged `db0ca3e` returned zero definitions for line 3 `hidden` in `const view = <Box>hidden</Box>; const v = hidden;` and reported character 19 with two occurrences. The first occurrence is JSX prose.
- The unshipped keyword-member candidate caused the same failure for JSX prose containing `.return /hidden/`, a case the baseline skipped. Classify JSX child text before retrying that lane so its fix cannot introduce this occurrence-order regression.

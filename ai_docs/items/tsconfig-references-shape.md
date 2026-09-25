# tsconfig-references-shape — Validate the tsconfig references shape

**row:** `tsconfig-references-shape` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/compiler/config-inputs.ts`
- `test/broken-tsconfig.test.ts`

## Acceptance

- [ ] A config whose `references` is not an array of `{path: string}` is reported as InvalidTsconfig for that config (partial results keep working).

## Evidence

- HEAD `src/compiler/config-inputs.ts:118` `references: (read.config.references ?? []).map((r: { path: string }) => resolveReferencePath(ts, p, r.path)),` — no shape check (broken-intermediate-descendants-unnamed executor).

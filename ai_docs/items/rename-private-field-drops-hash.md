# rename-private-field-drops-hash — Keep the # when renaming a private field

**row:** `rename-private-field-drops-hash` · **pri:** `High` · **size:** `S` · **verified:** `fc5f8cd8e007abfa24db7e06fd1d05095f2590cd`

## Anchors

- `src/compiler/edits.ts`
- `test/rename.test.ts`

## Acceptance

- [ ] rename_preview on a `#name` member keeps it private, or refuses with an existing coded error.
- [ ] A test pins the chosen behaviour.

## Evidence

- Pre-existing, I5, P1, L1. A rename of `#p` returns spans covering `#p` and each is replaced by the bare newName, so the field silently becomes public and can collide with an existing member. `#q` as newName is rejected by the identifier check, so no correct rename exists.
- Probed against the TypeScript 5.9.3 LanguageService by two agents; not reproduced through rename_preview end to end.

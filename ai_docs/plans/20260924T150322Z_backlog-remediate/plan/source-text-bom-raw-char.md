| Field | Content |
|---|---|
| Route | direct |
| Diagnosis | Confirmed at HEAD `e387a04`: `src/core/source-text.ts:9` is `export const BOM = '<raw U+FEFF>';` — the literal invisible character (bytes `EF BB BF` inside the quotes), invisible in review and fragile under editors that strip BOMs. |
| Approach | Acceptance (verbatim): "The constant is spelled with a `\uFEFF` escape and behavior is unchanged (existing BOM tests pass)." Implementation: `export const BOM = '\uFEFF';`. Optionally also spell `stripBom`'s `0xfeff` check against `BOM.charCodeAt(0)` — not required. Add one assertion that `BOM === '\uFEFF'` and `BOM.length === 1` next to the existing BOM tests. |
| Scope | Production 1 (`src/core/source-text.ts`); test 1 extended (`test/file-writer.test.ts`, which already covers BOM handling). |
| Tool policy | edit-only |
| Estimated context cost | 8000 |
| Risks | Confirm the edit writes an ASCII escape (6 bytes `\uFEFF`) and no raw U+FEFF remains anywhere in the file (`rg -c "\x{FEFF}" src/core/source-text.ts` → 0). 0 fanout — value unchanged. |
| Validation | `npx vitest run` on the BOM test file(s); `npx tsc --noEmit -p tsconfig.json`; `npm run typecheck && npm test`. Light gate acceptable (S, one-line value-preserving change). |
| Performance review | N/A. |
| CHANGELOG category | Changed |
| CHANGELOG entry (draft) | The UTF-8 BOM constant is written as a `\uFEFF` escape instead of a raw invisible character. |
| Backlog sync | Close rows: [source-text-bom-raw-char]. |

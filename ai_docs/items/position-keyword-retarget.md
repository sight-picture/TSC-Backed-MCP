# position-keyword-retarget — Stop keyword `text` from re-targeting to a neighbouring symbol

**row:** `position-keyword-retarget` · **pri:** `Medium` · **size:** `M`

## Anchors

- `src/core/position.ts`
- `src/worker/context.ts`
- `src/worker/handlers/symbols.ts`
- `src/tools/schema.ts`
- `test/position.test.ts`
- `test/locate.test.ts`

## Acceptance

- [ ] A reserved-word `text` (`export`, `function`, `class`, `return`, `const`, …) is refused with a coded error that lists the identifier tokens on that line; contextual keywords used as names (`type`, `string` in type position, etc.) keep working.
- [ ] `rename_preview {text:"export"}` no longer stages an editId.
- [ ] `symbol_info` never reports `name` equal to the queried keyword when the resolved symbol has a different name (`symbols.ts:72` fallback `String(req.text)`).
- [ ] The `text` field description and the S1 design Tokenization rule say what is refused.

## Evidence

- `rename_preview {file:"src/use.ts", line:3, text:"export", newName:"zzz"}` → editId renaming `use` (2 locations); `symbol_info {text:"function"}` → `name:"function"`, type `(b: Base) => string`; `find_references {text:"export"}` → references of `use` (raw/battery2.txt) — see `ai_docs/audits/20260924-0812/report.md`

## Context

Keywords are addressable by the S1 spec (Tokenization); the compiler then resolves a keyword offset to the enclosing/adjacent declaration, so the tool answers for a symbol the agent never named. Worst on the rename path, where an agent that trusts `totalLocations` without reading the diff would apply an unintended rename.

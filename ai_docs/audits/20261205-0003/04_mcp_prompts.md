# 04 — C3 Prompts and copy

No prompts (`prompts/list` → `-32601`, `ai_docs/audits/20261205-0003/raw/inventory.json`). Tool, parameter and server-instruction copy judged as LLM-facing text:

| check | result |
|---|---|
| every parameter described | yes, all 24 tools (`raw/inventory.txt`, `undescribed=` empty on every row) |
| tool descriptions | all ≤ 400 chars (largest 380, `rename_preview`); each states purpose, result shape and the next call (`name` is usable as `text` of a position tool) |
| references only to exposed tools | yes; the readonly profile's descriptions still mention only read tools (writers' names appear in `SERVER_INSTRUCTIONS` and in `workspace_close`, which is accurate: editIds exist only for staged previews) |
| instructions | present; state the ABSOLUTE-path rule, the `workspaceId` rule, the preview → apply → revert flow, and that structural search is out of scope (the prior `surface-copy-gaps` is fixed) |
| `symbol_search` "substring" claim | still wrong: `rived` finds no `Derived` (`raw/battery2.txt` line 7) — open row `symbol-search-substring-claim`, reconfirmed |
| unknown tool error | `Tool nope_tool not found`: names no valid tool and is an `isError` result (see BP-T-07, BP-A-05) |

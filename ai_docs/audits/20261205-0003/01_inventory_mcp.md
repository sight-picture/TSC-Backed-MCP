# 01 — Inventory (C-inventory)

| surface | full profile | readonly profile |
|---|---|---|
| tools | 24 | 20 (hidden: rename_apply, apply_with_verify, revert_last_apply, revert_apply_by_sequence) |
| resources / templates | none (`resources/list` → -32601) | same |
| prompts | none (`prompts/list` → -32601) | same |
| capabilities | `{"tools":{"listChanged":true}}` | same |
| `tools/list` bytes | 21556 (ceiling 23800, `test/structural/read-surface.test.ts`) | 19333 |
| instructions | 4 lines (absolute tsconfig path, workspaceId rule, edit/undo flow, ast-grep out of scope) | same |

Advertised capabilities match the live lists: `tools` present with 24 entries; no `resources`/`prompts`/`logging` advertised and their methods answer -32601.

## Tools

| tool | readOnlyHint | destructiveHint | required | params | desc chars |
|---|---|---|---|---|---|
| `server_info` | true | false | — | — | 35 |
| `workspace_load` | true | false | path | path | 263 |
| `workspace_list` | true | false | — | — | 64 |
| `workspace_status` | true | false | — | workspaceId | 238 |
| `workspace_close` | true | false | workspaceId | workspaceId | 317 |
| `diagnostic_details` | true | false | file, line, code | workspaceId, file, line, code, text | 358 |
| `document_symbols` | true | false | file | workspaceId, file, cap | 240 |
| `find_references` | true | false | file, line, text | workspaceId, file, line, text, occurrence, only, cap | 372 |
| `get_syntax_tree` | true | false | file | workspaceId, file, line, endLine, depth, cap | 353 |
| `goto_definition` | true | false | file, line, text | workspaceId, file, line, text, occurrence, cap | 243 |
| `find_implementations` | true | false | file, line, text | workspaceId, file, line, text, occurrence, cap | 323 |
| `goto_type_definition` | true | false | file, line, text | workspaceId, file, line, text, occurrence, cap | 207 |
| `symbol_info` | true | false | file, line, text | workspaceId, file, line, text, occurrence | 226 |
| `symbol_search` | true | false | query | workspaceId, query, kinds, includeDeclarations, cap | 334 |
| `type_hierarchy` | true | false | file, line, text | workspaceId, file, line, text, occurrence, cap | 278 |
| `callers_callees` | true | false | file, line, text | workspaceId, file, line, text, occurrence, direction, cap | 335 |
| `enclosing_symbol` | true | false | file, line | workspaceId, file, line, text, occurrence | 273 |
| `project_diagnostics` | true | false | — | workspaceId, project, files, severity, cap | 333 |
| `workspace_diagnostics` | true | false | — | workspaceId, severity | 225 |
| `rename_preview` | true | false | file, line, text, newName | workspaceId, file, line, text, occurrence, newName, cap, diffLimit | 380 |
| `rename_apply` | false | true | workspaceId, editId | workspaceId, editId | 268 |
| `apply_with_verify` | false | true | workspaceId, editId | workspaceId, editId | 210 |
| `revert_last_apply` | false | true | workspaceId | workspaceId | 134 |
| `revert_apply_by_sequence` | false | true | workspaceId, sequence | workspaceId, sequence | 156 |

All tools: `openWorldHint:false`, no `idempotentHint`, no `title`, no `outputSchema`.

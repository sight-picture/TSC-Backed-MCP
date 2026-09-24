# 01 — Inventory (raw: `raw/inventory.json`)

| method | full | readonly |
|---|---|---|
| `tools/list` | 24 tools, **23938 B** (wire, `JSON.stringify(result)`) | 20 tools, 21594 B |
| `resources/list` / `resources/templates/list` | -32601 Method not found | same |
| `prompts/list` | -32601 Method not found | same |
| `ping` | `{}` | `{}` |
| unknown tool | `isError` result "Tool no_such_tool not found" (SDK behaviour, not -32602) | same |

No resources or prompts are advertised, and both methods return -32601, which is consistent with that.

| tool | ro/destr hint | required | undescribed params | desc chars |
|---|---|---|---|---|
| server_info | T/F | — | — | 35 |
| workspace_load | T/F | path | — | 263 |
| workspace_list | T/F | — | — | 64 |
| workspace_status | T/F | — | — | 238 |
| workspace_close | T/F | workspaceId | **workspaceId** | 317 |
| diagnostic_details | T/F | file,line,code | — | 358 |
| document_symbols | T/F | file | — | 240 |
| find_references | T/F | file,line,text | — | 372 |
| get_syntax_tree | T/F | file | — | 353 |
| goto_definition | T/F | file,line,text | — | 243 |
| find_implementations | T/F | file,line,text | — | 323 |
| goto_type_definition | T/F | file,line,text | — | 207 |
| symbol_info | T/F | file,line,text | — | 226 |
| symbol_search | T/F | query | — | 345 |
| type_hierarchy | T/F | file,line,text | — | 278 |
| callers_callees | T/F | file,line,text | — | 335 |
| enclosing_symbol | T/F | file,line | — | 273 |
| project_diagnostics | T/F | — | — | 337 |
| workspace_diagnostics | T/F | — | — | 225 |
| rename_preview | T/F | file,line,text,newName | — | 380 |
| rename_apply | F/T | workspaceId,editId | **editId** | 186 |
| apply_with_verify | F/T | workspaceId,editId | **editId** | 321 |
| revert_last_apply | F/T | workspaceId | — | 116 |
| revert_apply_by_sequence | F/T | workspaceId,sequence | **workspaceId, sequence** | 147 |

No tool sets `outputSchema`, `idempotentHint`, `openWorldHint`, `title` or `additionalProperties`.

// The exact registered surface. Every task that adds a tool appends its name here (alphabetical);
// registration.test.ts and mcp-e2e.test.ts both assert against this one list.
export const EXPECTED_TOOLS = [
  'apply_with_verify',
  'callers_callees',
  'check_layer_violations',
  'diagnostic_details',
  'document_symbols',
  'enclosing_symbol',
  'find_circular_imports',
  'find_implementations',
  'find_references',
  'get_syntax_tree',
  'goto_definition',
  'goto_type_definition',
  'module_dependencies',
  'project_diagnostics',
  'project_graph',
  'rename_apply',
  'rename_preview',
  'revert_apply_by_sequence',
  'revert_last_apply',
  'server_info',
  'symbol_info',
  'symbol_search',
  'type_hierarchy',
  'workspace_close',
  'workspace_diagnostics',
  'workspace_list',
  'workspace_load',
  'workspace_status',
].sort();

export const WRITERS = ['apply_with_verify', 'rename_apply', 'revert_apply_by_sequence', 'revert_last_apply'];

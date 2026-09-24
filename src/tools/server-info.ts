import type { ToolDescriptor } from './types.js';

export const SERVER_NAME = 'tsc-backed-mcp';
export const SERVER_VERSION = '0.1.0';

// Returned once per session in the initialize result (not tools/list). Every line restates a
// behavior pinned elsewhere: workspace_load's absolute-path contract, the reader/writer workspaceId
// split (schema.ts), the rename/revert tool names, and the design's ast-grep route for structural search.
export const SERVER_INSTRUCTIONS = [
  'TypeScript semantic analysis and guarded renames, using each workspace\'s own typescript.',
  '- workspace_load takes an ABSOLUTE path to the root tsconfig.json; call workspace_close when done.',
  '- workspaceId: read tools may omit it only when exactly one workspace is loaded; mutating tools always require it.',
  '- Edits: rename_preview -> rename_apply or apply_with_verify (editId) -> revert_last_apply / revert_apply_by_sequence to undo (undo history persists across restarts).',
  '- Structural (non-semantic) search is out of scope: use ast-grep.',
].join('\n');

export const serverInfoTool = {
  name: 'server_info',
  readOnly: true,
  description: 'Server name, version and transport.',
  inputSchema: {},
  run(): { name: string; version: string; protocol: string } {
    return { name: SERVER_NAME, version: SERVER_VERSION, protocol: 'stdio' };
  },
} satisfies ToolDescriptor;

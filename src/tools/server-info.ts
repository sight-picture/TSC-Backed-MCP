import { MIN_TS_VERSION, MAX_TS_VERSION } from '../compiler/resolve-typescript.js';
import type { ToolDescriptor } from './types.js';

export const SERVER_NAME = 'tsc-backed-mcp';
export const SERVER_VERSION = '0.1.0';
const SUPPORTED_TYPESCRIPT_RANGE = `>=${MIN_TS_VERSION} <${MAX_TS_VERSION}`;

// Returned once per session in the initialize result (not tools/list). Every line restates a
// behavior pinned elsewhere: workspace_load's absolute-path contract, the reader/writer workspaceId
// split (schema.ts), the rename/revert tool names, the design's ast-grep route for structural search,
// and the resolver's compiler version bounds.
export const SERVER_INSTRUCTIONS = [
  'TypeScript semantic analysis and guarded edits, using each workspace\'s own typescript.',
  '- workspace_load takes an ABSOLUTE path to the root tsconfig.json; call workspace_close when done.',
  '- workspaceId: read tools may omit it only when exactly one workspace is loaded; mutating tools always require it.',
  '- Edits: rename_preview, code_fix_preview, add_import_preview, refactor_preview, extract_method_preview, extract_variable_preview, format_document_preview, format_range_preview, organize_imports_preview or remove_unused_imports_preview -> matching *_apply or generic apply_with_verify (editId) -> revert_last_apply / revert_apply_by_sequence to undo (undo history persists across restarts).',
  '- Structural (non-semantic) search is out of scope: use ast-grep.',
  `- Supported workspace TypeScript versions are ${SUPPORTED_TYPESCRIPT_RANGE}.`,
].join('\n');

export const serverInfoTool = {
  name: 'server_info',
  readOnly: true,
  description: 'Server name, version and transport.',
  inputSchema: {},
  run(): { name: string; version: string; protocol: string; supportedTypeScriptRange: string } {
    return {
      name: SERVER_NAME,
      version: SERVER_VERSION,
      protocol: 'stdio',
      supportedTypeScriptRange: SUPPORTED_TYPESCRIPT_RANGE,
    };
  },
} satisfies ToolDescriptor;

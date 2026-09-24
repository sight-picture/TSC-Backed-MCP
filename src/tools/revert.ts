import { sequenceField, writerWorkspaceIdField } from './schema.js';
import type { ToolDescriptor } from './types.js';

// Undo records persist across restarts: the host undo store (host/undo-store.ts) writes them under
// TS_MCP_STATE_DIR, keyed by tsconfig path, so reloading the same tsconfig restores the history.
export const revertLastApplyTool = {
  name: 'revert_last_apply',
  readOnly: false,
  description:
    'Undo the most recent apply in a workspace. Refuses (touching nothing) if any affected file changed since that apply.',
  inputSchema: { workspaceId: writerWorkspaceIdField },
  run: (rt, args: { workspaceId: string }) => rt.revertLast(args),
} satisfies ToolDescriptor;

export const revertApplyBySequenceTool = {
  name: 'revert_apply_by_sequence',
  readOnly: false,
  description:
    'Undo a specific apply by its sequence number. Refuses (touching nothing) if any affected file changed since that apply, including by a later apply.',
  inputSchema: { workspaceId: writerWorkspaceIdField, sequence: sequenceField },
  run: (rt, args: { workspaceId: string; sequence: number }) => rt.revertBySequence(args),
} satisfies ToolDescriptor;

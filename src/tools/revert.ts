import { sequenceField, writerWorkspaceIdField } from './schema.js';
import { writerResult } from './shape.js';
import type { ToolDescriptor } from './types.js';

// Undo records persist across restarts: the host undo store (host/undo-store.ts) writes them under
// TS_MCP_STATE_DIR, keyed by tsconfig path, so reloading the same tsconfig restores the history.
// The workspace root is resolved AFTER the revert, so a missing/unknown workspaceId still fails
// with the mutating error.
export const revertLastApplyTool = {
  name: 'revert_last_apply',
  readOnly: false,
  description:
    'Undo the latest apply; refuses (writes nothing) if an affected file changed since. files: workspace-relative, out-of-root in external.',
  inputSchema: { workspaceId: writerWorkspaceIdField },
  run: async (rt, args: { workspaceId: string }) => {
    const r = await rt.revertLast(args);
    return writerResult(r, rt.registry.resolve(args.workspaceId, { mutating: false }).rootDir);
  },
} satisfies ToolDescriptor;

export const revertApplyBySequenceTool = {
  name: 'revert_apply_by_sequence',
  readOnly: false,
  description:
    'Undo apply #sequence; refuses (writes nothing) if an affected file changed since, even by a later apply. files: workspace-relative, out-of-root in external.',
  inputSchema: { workspaceId: writerWorkspaceIdField, sequence: sequenceField },
  run: async (rt, args: { workspaceId: string; sequence: number }) => {
    const r = await rt.revertBySequence(args);
    return writerResult(r, rt.registry.resolve(args.workspaceId, { mutating: false }).rootDir);
  },
} satisfies ToolDescriptor;

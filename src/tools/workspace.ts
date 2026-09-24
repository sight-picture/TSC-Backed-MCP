import { z } from 'zod';
import type { ToolDescriptor } from './types.js';

export const workspaceLoadTool = {
  name: 'workspace_load',
  readOnly: true,
  description:
    'Load a workspace from an ABSOLUTE path to its root tsconfig.json (solution-style roots expand to their referenced projects). Uses the TypeScript installed in that workspace. Repeating the call with the same path reuses the workspace and respawns a crashed worker.',
  inputSchema: {
    path: z.string().describe('Absolute root tsconfig.json path, or its directory. Non-config files (package.json) are refused.'),
  },
  run: (rt, args: { path: string }) => rt.load(args.path),
} satisfies ToolDescriptor;

export const workspaceListTool = {
  name: 'workspace_list',
  readOnly: true,
  description: 'List loaded workspaces and whether each one\'s worker is running.',
  inputSchema: {},
  run: (rt) => ({ workspaces: rt.list() }),
} satisfies ToolDescriptor;

export const workspaceStatusTool = {
  name: 'workspace_status',
  readOnly: true,
  description:
    'Workspace health in one call: worker liveness, queued requests, the TypeScript version and where it was resolved from, and the file-bearing projects (fileCount is refreshed; projects whose tsconfig stopped parsing are listed in `failed`).',
  inputSchema: { workspaceId: z.string().optional().describe('Omit only when exactly one workspace is loaded.') },
  run: (rt, args: { workspaceId?: string }) => rt.status(args.workspaceId),
} satisfies ToolDescriptor;

export const workspaceCloseTool = {
  name: 'workspace_close',
  readOnly: true,
  description:
    'Unload a workspace and stop its worker. Staged, un-applied previews (editIds) are discarded. The undo history of already-applied edits is NOT: it persists in the undo scratchpad keyed by the tsconfig path, so loading that same tsconfig again restores it (under a newly issued workspaceId, since ids are never reused).',
  inputSchema: { workspaceId: z.string() },
  run: (rt, args: { workspaceId: string }) => rt.close(args.workspaceId),
} satisfies ToolDescriptor;

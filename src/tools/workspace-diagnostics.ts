import { z } from 'zod';
import { workspaceIdField } from './schema.js';
import { workspaceDiagnosticsResult, type RawWorkspaceDiagnostics } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const workspaceDiagnosticsTool = {
  name: 'workspace_diagnostics',
  readOnly: true,
  description:
    'Health of the whole workspace in one small answer: diagnostic counts by code and severity, the worst files, and how many files were checked. Never lists individual diagnostics: follow up with project_diagnostics(files=[...]).',
  workerKind: 'workspaceDiagnostics',
  inputSchema: {
    workspaceId: workspaceIdField,
    severity: z.enum(['error', 'warning', 'suggestion', 'message']).optional().describe('Count only this severity.'),
  },
  run: async (rt, args: { workspaceId?: string; severity?: 'error' | 'warning' | 'suggestion' | 'message' }) => {
    const { result, rootDir } = await rt.query<RawWorkspaceDiagnostics>('workspaceDiagnostics', args);
    return workspaceDiagnosticsResult(result, rootDir);
  },
} satisfies ToolDescriptor & { workerKind: string };

import { z } from 'zod';
import { capField, workspaceIdField } from './schema.js';
import { diagnosticsResult, type RawDiagnostics } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const projectDiagnosticsTool = {
  name: 'project_diagnostics',
  readOnly: true,
  description:
    'Compiler errors/warnings, grouped by file as {line, character, code, severity, message}, with a summary of counts by code and severity (true counts even when capped). `files` checks exactly those files (use it after an edit); `project` restricts to one tsconfig; default is every project. Files no project owns are listed in `unchecked`.',
  workerKind: 'projectDiagnostics',
  inputSchema: {
    workspaceId: workspaceIdField,
    project: z.string().optional().describe(
      'Workspace-relative or absolute tsconfig path of one project: checks the files it owns (a file listed by several projects belongs to the first). Ignored when `files` is set.',
    ),
    files: z.array(z.string()).min(1).optional().describe('Workspace-relative or absolute files to check (each by its owning project).'),
    severity: z.enum(['error', 'warning', 'suggestion', 'message']).optional().describe('Keep only this severity.'),
    cap: capField,
  },
  run: async (
    rt,
    args: { workspaceId?: string; project?: string; files?: string[]; severity?: 'error' | 'warning' | 'suggestion' | 'message'; cap?: number },
  ) => {
    const { result, rootDir } = await rt.query<RawDiagnostics>('projectDiagnostics', args);
    return diagnosticsResult(result, rootDir);
  },
} satisfies ToolDescriptor & { workerKind: string };

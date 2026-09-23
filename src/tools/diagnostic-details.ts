import { z } from 'zod';
import { fileField, workspaceIdField } from './schema.js';
import { diagnosticDetailsResult, type RawDiagnosticDetails } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const diagnosticDetailsTool = {
  name: 'diagnostic_details',
  readOnly: true,
  description:
    'Available code fixes for one diagnostic: pass `file`, `line` and `code` as project_diagnostics reported them. Returns the diagnostic, {fixName, fixId?, description} per fix (empty when none) and related information. Several same-code diagnostics on the line: leftmost unless `text` picks one; `matches` counts them. NoDiagnostic lists the codes on that line.',
  workerKind: 'diagnosticDetails',
  inputSchema: {
    workspaceId: workspaceIdField,
    file: fileField,
    line: z.number().int().min(1).describe('1-based line of the diagnostic.'),
    code: z.number().int().describe('Diagnostic code, e.g. 2552.'),
    text: z.string().min(1).optional().describe('Exact text of the diagnostic span, to pick between several diagnostics with the same code on the line.'),
  },
  run: async (rt, args: { workspaceId?: string; file: string; line: number; code: number; text?: string }) => {
    const { result, rootDir } = await rt.query<RawDiagnosticDetails>('diagnosticDetails', args);
    return diagnosticDetailsResult(result, rootDir);
  },
} satisfies ToolDescriptor & { workerKind: string };

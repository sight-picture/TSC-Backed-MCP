import { capField, positionFields, workspaceIdField } from './schema.js';
import { usageResult, type RawUsage } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const gotoDefinitionTool = {
  name: 'goto_definition',
  readOnly: true,
  description:
    'Definition location(s) of the symbol at file:line, addressed by its identifier `text`. Results are grouped by file as {line, text, src}; `at` echoes the resolved position. Files outside the workspace root are answered and listed in `external`.',
  workerKind: 'gotoDefinition',
  inputSchema: { workspaceId: workspaceIdField, ...positionFields, cap: capField },
  run: async (rt, args: { workspaceId?: string; file: string; line: number; text: string; occurrence?: number; cap?: number }) => {
    const { result, rootDir, file } = await rt.query<RawUsage>('gotoDefinition', args);
    return usageResult(result, rootDir, file);
  },
} satisfies ToolDescriptor & { workerKind: string };

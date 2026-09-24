import { capField, positionFields, workspaceIdField } from './schema.js';
import { usageResult, type RawUsage } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const gotoTypeDefinitionTool = {
  name: 'goto_type_definition',
  readOnly: true,
  description:
    'Declaration of the TYPE of the value at file:line (`text`): from a variable, parameter or property to its class/interface/alias. Grouped by file as {line, text, src, kind}; `at` echoes the resolved position.',
  workerKind: 'gotoTypeDefinition',
  inputSchema: { workspaceId: workspaceIdField, ...positionFields, cap: capField },
  run: async (rt, args: { workspaceId?: string; file: string; line: number; text: string; occurrence?: number; cap?: number }) => {
    const { result, rootDir, file } = await rt.query<RawUsage>('gotoTypeDefinition', args);
    return usageResult(result, rootDir, file);
  },
} satisfies ToolDescriptor & { workerKind: string };

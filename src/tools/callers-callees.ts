import { z } from 'zod';
import { capField, positionFields, workspaceIdField } from './schema.js';
import { callsResult, type RawCalls } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const callersCalleesTool = {
  name: 'callers_callees',
  readOnly: true,
  description:
    'Call hierarchy of the function, method or class at file:line (`text`). callers: functions that call it (across projects that see the file); callees: what it calls (library targets appear as external). Each side is a grouped envelope of declaration-name hits; top-level code is kind module with empty text. `direction` defaults to both.',
  workerKind: 'callersCallees',
  inputSchema: {
    workspaceId: workspaceIdField,
    ...positionFields,
    direction: z.enum(['callers', 'callees', 'both']).optional().describe('Which side to return (default both).'),
    cap: capField,
  },
  run: async (
    rt,
    args: { workspaceId?: string; file: string; line: number; text: string; occurrence?: number; direction?: 'callers' | 'callees' | 'both'; cap?: number },
  ) => {
    const { result, rootDir, file } = await rt.query<RawCalls>('callersCallees', args);
    return callsResult(result, rootDir, file);
  },
} satisfies ToolDescriptor & { workerKind: string };

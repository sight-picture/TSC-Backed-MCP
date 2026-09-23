import { z } from 'zod';
import { capField, positionFields, workspaceIdField } from './schema.js';
import { usageResult, type RawUsage } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const findReferencesTool = {
  name: 'find_references',
  readOnly: true,
  description:
    'References to the symbol at file:line (identifier `text`), searched across every project that can see the file. Grouped by file as {line, text, src}; w:true marks writes. `only`: "writes" keeps write accesses, "type-positions" keeps type usages (annotation, extends/implements, type argument, new, as/satisfies). `projects` lists projects consulted.',
  workerKind: 'findReferences',
  inputSchema: {
    workspaceId: workspaceIdField,
    ...positionFields,
    only: z.enum(['writes', 'type-positions']).optional().describe('Filter the references.'),
    cap: capField,
  },
  run: async (
    rt,
    args: { workspaceId?: string; file: string; line: number; text: string; occurrence?: number; only?: 'writes' | 'type-positions'; cap?: number },
  ) => {
    const { result, rootDir, file } = await rt.query<RawUsage>('findReferences', args);
    return usageResult(result, rootDir, file);
  },
} satisfies ToolDescriptor & { workerKind: string };

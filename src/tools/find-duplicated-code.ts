import { z } from 'zod';
import { graphFields, type GraphArgs } from './schema.js';
import { duplicatedCodeResult } from './shape.js';
import type { RawDuplicatedCode } from '../worker/handlers/structure.js';
import type { ToolDescriptor } from './types.js';

export const findDuplicatedCodeTool = {
  name: 'find_duplicated_code',
  readOnly: true,
  description:
    'Find maximal repeated compiler token runs, including overlaps. Ignore trivia, retain names and literal values. Project and files select groups with a matching occurrence and keep partners. Cap groups, with two ranges each plus 500 shared extras. Check omittedOccurrences and incomplete.',
  workerKind: 'findDuplicatedCode',
  inputSchema: {
    ...graphFields,
    minTokens: z.number().int().min(20).max(500).optional().describe('Minimum tokens per run (default 50).'),
  },
  run: async (rt, args: GraphArgs & { minTokens?: number }) => {
    const { result, rootDir } = await rt.query<RawDuplicatedCode>('findDuplicatedCode', args);
    return duplicatedCodeResult(result, rootDir);
  },
} satisfies ToolDescriptor & { workerKind: string };

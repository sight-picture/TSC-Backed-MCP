import { z } from 'zod';
import type { RawCircularImports } from '../worker/handlers/structure.js';
import { graphFields, type GraphArgs } from './schema.js';
import { circularImportsResult } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const findCircularImportsTool = {
  name: 'find_circular_imports',
  readOnly: true,
  description:
    'Find cyclic module groups per project, including self-imports. Project limits results. Files match any member and return the whole group. Cap counts groups. Incomplete marks missing adjacency or failed projects. Replay project and files together with the same options and healthy owners. Explicit files can raise owner errors even for a partial result.',
  workerKind: 'findCircularImports',
  inputSchema: {
    ...graphFields,
    includeTypeOnly: z.boolean().optional().describe('Include type-only edges alongside runtime edges (default false).'),
  },
  run: async (rt, args: GraphArgs & { includeTypeOnly?: boolean }) => {
    const { result, rootDir } = await rt.query<RawCircularImports>('findCircularImports', args);
    return circularImportsResult(result, rootDir);
  },
} satisfies ToolDescriptor & { workerKind: string };

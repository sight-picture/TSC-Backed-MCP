import { z } from 'zod';
import { graphFields, type GraphArgs } from './schema.js';
import { unusedSymbolsResult } from './shape.js';
import type { RawUnusedSymbols } from '../worker/handlers/structure.js';
import type { ToolDescriptor } from './types.js';

export const findUnusedSymbolsTool = {
  name: 'find_unused_symbols',
  readOnly: true,
  description:
    'Find compiler-reported unused locals and export candidates unreachable from public entries or package bins. Add public entryPoints to declared package roots. Project and files filter results only. Incomplete coverage makes export candidates provisional.',
  workerKind: 'findUnusedSymbols',
  inputSchema: { ...graphFields, entryPoints: z.array(z.string().min(1)).min(1).optional().describe('Additional public source entries, relative to the workspace or absolute.') },
  run: async (rt, args: GraphArgs & { entryPoints?: string[] }) => {
    const { result, rootDir } = await rt.query<RawUnusedSymbols>('findUnusedSymbols', args);
    return unusedSymbolsResult(result, rootDir);
  },
} satisfies ToolDescriptor & { workerKind: string };

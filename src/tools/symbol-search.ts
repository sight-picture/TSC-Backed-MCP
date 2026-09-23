import { z } from 'zod';
import { capField, workspaceIdField } from './schema.js';
import { symbolSearchResult, type RawSymbolSearch } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const symbolSearchTool = {
  name: 'symbol_search',
  readOnly: true,
  description:
    'Find declarations by name across the whole workspace (all projects, deduped, ranked: exact, prefix, substring, camelCase). Returns {name, kind, container, file, line}; `name` is usable as the `text` of a position tool on that line. Library declarations excluded unless includeDeclarations. fetchLimited: total is a lower bound, narrow the query.',
  workerKind: 'symbolSearch',
  inputSchema: {
    workspaceId: workspaceIdField,
    query: z.string().min(1).describe('Symbol name or prefix (camelCase abbreviations work).'),
    kinds: z.array(z.string()).optional().describe(
        'Keep only these compiler kinds: class, interface, type, enum, "enum member", function, const, let, var, method, property, alias, module. Any other string matches nothing.',
      ),
    includeDeclarations: z.boolean().optional().describe('Also search .d.ts files (default false).'),
    cap: capField,
  },
  run: async (rt, args: { workspaceId?: string; query: string; kinds?: string[]; includeDeclarations?: boolean; cap?: number }) => {
    const { result, rootDir } = await rt.query<RawSymbolSearch>('symbolSearch', args);
    return symbolSearchResult(result, rootDir);
  },
} satisfies ToolDescriptor & { workerKind: string };

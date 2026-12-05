import { z } from 'zod';
import { capField, workspaceIdField } from './schema.js';
import { symbolSearchResult, type RawSymbolSearch } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const symbolSearchTool = {
  name: 'symbol_search',
  readOnly: true,
  description:
    'Find workspace declarations, deduped across projects. Ranks exact, prefix, substring, camelCase. Substrings can match word starts or capitals. Query chunks with capitals can match midword in exact case. Results {name, kind, container, file, line}. Use `name` as `text`. Libraries require includeDeclarations. fetchLimited marks a lower-bound total.',
  workerKind: 'symbolSearch',
  inputSchema: {
    workspaceId: workspaceIdField,
    query: z.string().min(1).describe('Name or pattern. See tool description.'),
    kinds: z.array(z.string()).optional().describe(
        'Keep only these compiler kinds: class, interface, type, enum, "enum member", function, const, let, var, method, property, alias, module. Any other string matches nothing.',
      ),
    includeDeclarations: z.boolean().optional().describe('Also search .d.ts, node_modules, default lib.'),
    cap: capField,
  },
  run: async (rt, args: { workspaceId?: string; query: string; kinds?: string[]; includeDeclarations?: boolean; cap?: number }) => {
    const { result, rootDir } = await rt.query<RawSymbolSearch>('symbolSearch', args);
    return symbolSearchResult(result, rootDir);
  },
} satisfies ToolDescriptor & { workerKind: string };

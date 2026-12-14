import { z } from 'zod';
import { MAX_NODE_CAP } from '../core/caps.js';
import { fileField, workspaceIdField } from './schema.js';
import { relativizer } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const getSyntaxTreeTool = {
  name: 'get_syntax_tree',
  readOnly: true,
  description:
    'Compact syntax tree of a file or a line region: nested {kind, line, endLine, children, text (identifiers)}, root SourceFile. Kind names are canonical (EqualsToken, not FirstAssignment). Bounded by `depth` (default 3) and `cap` nodes (default 300); `more` on a node counts children left out, truncated:true says the cap was hit. Narrow with line/endLine.',
  workerKind: 'syntaxTree',
  inputSchema: {
    workspaceId: workspaceIdField,
    file: fileField,
    line: z.number().int().min(1).optional().describe('First line of a region (1-based).'),
    endLine: z.number().int().min(1).optional().describe('Last line of the region (default: line).'),
    depth: z.number().int().min(0).max(20).optional().describe('Levels below the root (default 3).'),
    cap: z.number().int().min(1).max(MAX_NODE_CAP).optional().describe('Maximum nodes returned (default 300).'),
  },
  run: async (rt, args: { workspaceId?: string; file: string; line?: number; endLine?: number; depth?: number; cap?: number }) => {
    const { result, rootDir, file } = await rt.query<{ tree: unknown; nodes: number; truncated?: true }>('syntaxTree', args);
    return {
      ...result,
      ...(file !== undefined && relativizer(rootDir)(file).external ? { queriedFileExternal: true as const } : {}),
    };
  },
} satisfies ToolDescriptor & { workerKind: string };

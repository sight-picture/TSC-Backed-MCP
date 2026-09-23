import { z } from 'zod';
import { fileField, workspaceIdField } from './schema.js';
import { relativizer } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const enclosingSymbolTool = {
  name: 'enclosing_symbol',
  readOnly: true,
  description:
    "The declarations containing file:line, outermost first, as {name, kind, line, endLine}: which function/class/method a line is in. Without `text` the chain is taken at the line's first non-whitespace column; with `text` at that token (use it on one-line multi-symbol lines).",
  workerKind: 'enclosingSymbol',
  inputSchema: {
    workspaceId: workspaceIdField,
    file: fileField,
    line: z.number().int().min(1).describe('1-based line, as shown by Read/grep.'),
    text: z.string().min(1).optional().describe('Identifier on that line to take the chain at (optional).'),
    occurrence: z.number().int().min(1).optional().describe('Which match when `text` repeats on the line (default 1).'),
  },
  run: async (rt, args: { workspaceId?: string; file: string; line: number; text?: string; occurrence?: number }) => {
    const { result, rootDir, file } = await rt.query<{ at: { line: number; character: number }; chain: unknown[] }>('enclosingSymbol', args);
    return {
      chain: result.chain,
      at: result.at,
      ...(file !== undefined && relativizer(rootDir)(file).external ? { queriedFileExternal: true as const } : {}),
    };
  },
} satisfies ToolDescriptor & { workerKind: string };

import { positionFields, workspaceIdField } from './schema.js';
import { symbolInfoResult, type RawSymbolInfo } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const symbolInfoTool = {
  name: 'symbol_info',
  readOnly: true,
  description:
    'What the symbol at file:line (`text`) is, in one call: {name, kind, type, signatures (call, or construct for a class), doc, declaredAt {file, line, text}}. Empty fields are omitted. A keyword or non-symbol is a NoSymbol error.',
  workerKind: 'symbolInfo',
  inputSchema: { workspaceId: workspaceIdField, ...positionFields },
  run: async (rt, args: { workspaceId?: string; file: string; line: number; text: string; occurrence?: number }) => {
    const { result, rootDir, file } = await rt.query<RawSymbolInfo>('symbolInfo', args);
    return symbolInfoResult(result, rootDir, file);
  },
} satisfies ToolDescriptor & { workerKind: string };

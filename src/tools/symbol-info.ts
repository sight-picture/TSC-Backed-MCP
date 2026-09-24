import { positionFields, workspaceIdField } from './schema.js';
import { symbolInfoResult, type RawSymbolInfo } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const symbolInfoTool = {
  name: 'symbol_info',
  readOnly: true,
  description:
    "The symbol at file:line (`text`): {name, kind, type, signatures (call, or `new (...)`), doc, declaredAt {file, line, text}}. Omits empty fields and an overload set's `type`. Reserved word: SymbolNotOnLine; no symbol: NoSymbol.",
  workerKind: 'symbolInfo',
  inputSchema: { workspaceId: workspaceIdField, ...positionFields },
  run: async (rt, args: { workspaceId?: string; file: string; line: number; text: string; occurrence?: number }) => {
    const { result, rootDir, file } = await rt.query<RawSymbolInfo>('symbolInfo', args);
    return symbolInfoResult(result, rootDir, file);
  },
} satisfies ToolDescriptor & { workerKind: string };

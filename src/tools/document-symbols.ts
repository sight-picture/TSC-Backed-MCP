import { capField, fileField, workspaceIdField } from './schema.js';
import { symbolsResult, type RawSymbols } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const documentSymbolsTool = {
  name: 'document_symbols',
  readOnly: true,
  description:
    'Top-level declarations of a file as {name, kind, line, text}, in source order; each is directly usable as a line+text position. Imports and re-exports are omitted and counted in importsOmitted. Capped (default 100): total is the true count.',
  workerKind: 'documentSymbols',
  inputSchema: { workspaceId: workspaceIdField, file: fileField, cap: capField },
  run: async (rt, args: { workspaceId?: string; file: string; cap?: number }) => {
    const { result, rootDir, file } = await rt.query<RawSymbols>('documentSymbols', args);
    return symbolsResult(result, rootDir, file);
  },
} satisfies ToolDescriptor & { workerKind: string };

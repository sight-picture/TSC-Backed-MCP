import { z } from 'zod';
import type { ToolDescriptor } from './types.js';

export const documentSymbolsTool = {
  name: 'document_symbols',
  readOnly: true,
  description:
    'Top-level symbols of a file, with the offset of each symbol name. ' +
    '"queriedFileExternal" is true when `file` lies outside the workspace root (e.g. a sibling-include path); the file is still answered.',
  workerKind: 'documentSymbols',
  inputSchema: { workspaceId: z.string().optional().describe('Omit only when exactly one workspace is loaded.'), file: z.string().describe('Absolute path of a source file owned by a loaded project.') },
  run: (rt, args: { workspaceId?: string; file: string }) => rt.read('documentSymbols', args),
} satisfies ToolDescriptor & { workerKind: string };

import { z } from 'zod';
import type { ToolDescriptor } from './types.js';

export const gotoDefinitionTool = {
  name: 'goto_definition',
  readOnly: true,
  description: 'Definition location(s) of the symbol at a position.',
  workerKind: 'gotoDefinition',
  inputSchema: { workspaceId: z.string().optional().describe('Omit only when exactly one workspace is loaded.'), file: z.string().describe('Absolute path of a source file owned by a loaded project.'), position: z.number().int().min(0).describe('Character offset into the file (0-based, BOM excluded).') },
  run: (rt, args: { workspaceId?: string; file: string; position: number }) => rt.read('gotoDefinition', args),
} satisfies ToolDescriptor & { workerKind: string };

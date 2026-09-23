import { z } from 'zod';
import type { ToolDescriptor } from './types.js';

export const findReferencesTool = {
  name: 'find_references',
  readOnly: true,
  description:
    'References to the symbol at a position, searched across every project that can see the file (its owner plus any sibling whose program imports it), reported as "projects". Results are capped; "total" is the true count, "cap" is the effective limit applied, and "omitted" is how many references were dropped (0 when nothing was). ' +
    '"queriedFileExternal" is true when `file` lies outside the workspace root; each item carries "external" when its own file does, too (e.g. a sibling-include path) — such items are still answered, not refused.',
  workerKind: 'findReferences',
  inputSchema: {
    workspaceId: z.string().optional().describe('Omit only when exactly one workspace is loaded.'),
    file: z.string().describe('Absolute path of a source file owned by a loaded project.'),
    position: z.number().int().min(0).describe('Character offset into the file (0-based, BOM excluded).'),
    cap: z.number().int().min(1).optional().describe('Maximum items to return (default 500).'),
  },
  run: (rt, args: { workspaceId?: string; file: string; position: number; cap?: number }) => rt.read('findReferences', args),
} satisfies ToolDescriptor & { workerKind: string };

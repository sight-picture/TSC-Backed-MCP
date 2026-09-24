import { capField, positionFields, workspaceIdField } from './schema.js';
import { typeHierarchyResult, type RawHierarchy } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const typeHierarchyTool = {
  name: 'type_hierarchy',
  readOnly: true,
  description:
    'Ancestors and descendants of the class/interface at file:line (`text`). supers: transitive extends/implements chain, nearest first, each once, with rel and depth. subs: every derived/implementing type across projects that see the file (queried type excluded); `cap` bounds subs.',
  workerKind: 'typeHierarchy',
  inputSchema: { workspaceId: workspaceIdField, ...positionFields, cap: capField },
  run: async (rt, args: { workspaceId?: string; file: string; line: number; text: string; occurrence?: number; cap?: number }) => {
    const { result, rootDir, file } = await rt.query<RawHierarchy>('typeHierarchy', args);
    return typeHierarchyResult(result, rootDir, file);
  },
} satisfies ToolDescriptor & { workerKind: string };

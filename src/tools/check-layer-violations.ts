import { z } from 'zod';
import type { RawLayerViolations } from '../worker/handlers/structure.js';
import { graphFields, type GraphArgs } from './schema.js';
import { layerViolationsResult } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const checkLayerViolationsTool = {
  name: 'check_layer_violations',
  readOnly: true,
  description:
    'Report imports from lower to higher layers per project, including type-only sites. Files select outgoing sources. Each site shows zero-based layer indices. unmatchedLayerPatterns covers all modules in selected projects, including targets outside files. Incomplete coverage makes this list provisional.',
  workerKind: 'checkLayerViolations',
  inputSchema: {
    ...graphFields,
    layers: z.array(z.array(z.string())).describe(
      'Highest layer first. Match whole path components or dotted workspace-relative module prefixes. First match wins. A pattern may belong to only one layer.',
    ),
  },
  run: async (rt, args: GraphArgs & { layers: string[][] }) => {
    const { result, rootDir } = await rt.query<RawLayerViolations>('checkLayerViolations', args);
    return layerViolationsResult(result, rootDir);
  },
} satisfies ToolDescriptor & { workerKind: string };

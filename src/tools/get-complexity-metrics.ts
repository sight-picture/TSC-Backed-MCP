import { graphFields, type GraphArgs } from './schema.js';
import { complexityMetricsResult } from './shape.js';
import type { RawComplexityMetrics } from '../worker/handlers/structure.js';
import type { ToolDescriptor } from './types.js';

export const getComplexityMetricsTool = {
  name: 'get_complexity_metrics',
  readOnly: true,
  description:
    'Score each callable once under its first owner. Start at 1 and add each if, loop, non-default case, catch, ternary, &&, || and ??. Nested callables score separately. Filter by project and source files. Incomplete marks failed projects.',
  workerKind: 'getComplexityMetrics',
  inputSchema: graphFields,
  run: async (rt, args: GraphArgs) => {
    const { result, rootDir } = await rt.query<RawComplexityMetrics>('getComplexityMetrics', args);
    return complexityMetricsResult(result, rootDir);
  },
} satisfies ToolDescriptor & { workerKind: string };

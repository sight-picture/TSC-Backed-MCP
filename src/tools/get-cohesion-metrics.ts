import { graphFields, type GraphArgs } from './schema.js';
import { cohesionMetricsResult } from './shape.js';
import type { RawCohesionMetrics } from '../worker/handlers/structure.js';
import type { ToolDescriptor } from './types.js';

export const getCohesionMetricsTool = {
  name: 'get_cohesion_metrics',
  readOnly: true,
  description:
    'For each class under its first owner, score the fraction of unordered instance-method pairs sharing a field by symbol. Null below two methods. Excludes constructors, accessors, signatures, static and inherited methods. Filter by project and source files. Incomplete marks failed projects.',
  workerKind: 'getCohesionMetrics',
  inputSchema: graphFields,
  run: async (rt, args: GraphArgs) => {
    const { result, rootDir } = await rt.query<RawCohesionMetrics>('getCohesionMetrics', args);
    return cohesionMetricsResult(result, rootDir);
  },
} satisfies ToolDescriptor & { workerKind: string };

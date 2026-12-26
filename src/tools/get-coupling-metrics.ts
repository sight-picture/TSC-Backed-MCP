import { graphFields, type GraphArgs } from './schema.js';
import { couplingMetricsResult } from './shape.js';
import type { RawCouplingMetrics } from '../worker/handlers/structure.js';
import type { ToolDescriptor } from './types.js';

export const getCouplingMetricsTool = {
  name: 'get_coupling_metrics',
  readOnly: true,
  description:
    'Count distinct internal importers (ca) and imports (ce) per module and project, including type-only edges. Instability is ce / (ca + ce), null for isolated modules. External library targets are separate. Filter rows by project and files after counting. Incomplete marks missing coverage.',
  workerKind: 'getCouplingMetrics',
  inputSchema: graphFields,
  run: async (rt, args: GraphArgs) => {
    const { result, rootDir } = await rt.query<RawCouplingMetrics>('getCouplingMetrics', args);
    return couplingMetricsResult(result, rootDir);
  },
} satisfies ToolDescriptor & { workerKind: string };

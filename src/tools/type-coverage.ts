import { graphFields, type GraphArgs } from './schema.js';
import { typeCoverageResult } from './shape.js';
import type { RawTypeCoverage } from '../worker/handlers/structure.js';
import type { ToolDescriptor } from './types.js';

export const typeCoverageTool = {
  name: 'type_coverage',
  readOnly: true,
  description:
    'Measure top-level any across named variables, parameters, properties and callable returns, including error-any. Count explicit annotations and inferred any separately. Filter by project and files under first ownership. Cap only any locations (default 100, max 500). Coverage is the fraction of sites without any, null for no sites. Incomplete marks failed projects.',
  workerKind: 'typeCoverage',
  inputSchema: graphFields,
  run: async (rt, args: GraphArgs) => {
    const { result, rootDir } = await rt.query<RawTypeCoverage>('typeCoverage', args);
    return typeCoverageResult(result, rootDir);
  },
} satisfies ToolDescriptor & { workerKind: string };

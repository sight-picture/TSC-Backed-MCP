import { graphFields, type GraphArgs } from './schema.js';
import { moduleDependenciesResult } from './shape.js';
import type { RawModuleDependencies } from '../worker/handlers/structure.js';
import type { ToolDescriptor } from './types.js';

export const moduleDependenciesTool = {
  name: 'module_dependencies',
  readOnly: true,
  description:
    'Show per-project outgoing module edges by source, including type-only imports and exports, dynamic imports and require. Files select sources. Project restricts membership. Unresolved and nonliteral sites share the cap. Incomplete marks unavailable adjacency or failed projects.',
  workerKind: 'moduleDependencies',
  inputSchema: graphFields,
  run: async (rt, args: GraphArgs) => {
    const { result, rootDir } = await rt.query<RawModuleDependencies>('moduleDependencies', args);
    return moduleDependenciesResult(result, rootDir);
  },
} satisfies ToolDescriptor & { workerKind: string };

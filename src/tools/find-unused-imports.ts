import { graphFields, type GraphArgs } from './schema.js';
import { unusedImportsResult } from './shape.js';
import type { RawUnusedImports } from '../worker/handlers/structure.js';
import type { ToolDescriptor } from './types.js';

export const findUnusedImportsTool = {
  name: 'find_unused_imports',
  readOnly: true,
  description:
    'Report each unused local import binding under its first owner. Count value and type uses, including attached JS JSDoc. Include JS @import bindings. Skip bare and empty imports. Usage is whole if every binding in the declaration is unused, partial otherwise. Filter by project and source files. Incomplete marks failed projects.',
  workerKind: 'findUnusedImports',
  inputSchema: graphFields,
  run: async (rt, args: GraphArgs) => {
    const { result, rootDir } = await rt.query<RawUnusedImports>('findUnusedImports', args);
    return unusedImportsResult(result, rootDir);
  },
} satisfies ToolDescriptor & { workerKind: string };

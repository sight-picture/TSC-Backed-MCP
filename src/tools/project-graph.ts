import { graphFields, type GraphArgs } from './schema.js';
import { projectGraphResult } from './shape.js';
import type { RawProjectGraph } from '../worker/handlers/structure.js';
import type { ToolDescriptor } from './types.js';

export const projectGraphTool = {
  name: 'project_graph',
  readOnly: true,
  description:
    'Show loaded configs, direct references and first-owner file counts, including empty solution roots and broken or missing configs. Files select their owners. Project intersects that selection. Repeat workspace_load to pick up changed references.',
  workerKind: 'projectGraph',
  inputSchema: graphFields,
  run: async (rt, args: GraphArgs) => {
    const { result, rootDir } = await rt.query<RawProjectGraph>('projectGraph', args);
    return projectGraphResult(result, rootDir);
  },
} satisfies ToolDescriptor & { workerKind: string };

import { z } from 'zod';
import type { ToolDescriptor } from './types.js';

export const documentSymbolsTool = {
  name: 'document_symbols',
  readOnly: true,
  description:
    'Top-level symbols of a file, with the offset of each symbol name. Import and re-export bindings (`import { x }`, `import * as ns`, `import type { T }`, `export { x } from "./y"`) are NOT symbols declared here, so they are left out and counted in "importsOmitted" instead. ' +
    'Results are capped after that filtering: "total" is the true count of declarations in the file, "cap" is the effective limit applied, and "omitted" is how many declarations were dropped by the cap (0 when nothing was) — so total + importsOmitted is the file\'s full top-level item count. ' +
    '"queriedFileExternal" is true when `file` lies outside the workspace root (e.g. a sibling-include path); the file is still answered.',
  workerKind: 'documentSymbols',
  inputSchema: {
    workspaceId: z.string().optional().describe('Omit only when exactly one workspace is loaded.'),
    file: z.string().describe('Absolute path of a source file owned by a loaded project.'),
    cap: z.number().int().min(1).optional().describe('Maximum symbols to return (default 500).'),
  },
  run: (rt, args: { workspaceId?: string; file: string; cap?: number }) => rt.read('documentSymbols', args),
} satisfies ToolDescriptor & { workerKind: string };

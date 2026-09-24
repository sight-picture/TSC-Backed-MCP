import { capField, positionFields, workspaceIdField } from './schema.js';
import { usageResult, type RawUsage } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const findImplementationsTool = {
  name: 'find_implementations',
  readOnly: true,
  description:
    'Implementations of the interface, abstract member, class or method at file:line (`text`): implementing/extending classes, extending interfaces and overriding members, searched across every project that sees the file. The queried declaration and non-declaration hits are excluded. Grouped by file as {line, text, src, kind}.',
  workerKind: 'findImplementations',
  inputSchema: { workspaceId: workspaceIdField, ...positionFields, cap: capField },
  run: async (rt, args: { workspaceId?: string; file: string; line: number; text: string; occurrence?: number; cap?: number }) => {
    const { result, rootDir, file } = await rt.query<RawUsage>('findImplementations', args);
    return usageResult(result, rootDir, file);
  },
} satisfies ToolDescriptor & { workerKind: string };

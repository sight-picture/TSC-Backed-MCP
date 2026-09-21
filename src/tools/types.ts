import type { ZodRawShape } from 'zod';
import type { Runtime } from '../host/runtime.js';

// One descriptor per MCP tool. `name` and `readOnly` stay adjacent and literal: the structural
// guard (test/structural) discovers tools by scanning src/tools for exactly that pair.
export type ToolDescriptor = {
  name: string;
  readOnly: boolean;
  description: string;
  inputSchema: ZodRawShape;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  run: (rt: Runtime, args: any) => unknown | Promise<unknown>;
};

import type { ZodRawShape } from 'zod';
import type { Runtime } from '../host/runtime.js';

// One descriptor per MCP tool. `name` and `readOnly` stay adjacent and literal: the structural
// guard (test/structural) discovers tools by scanning src/tools for exactly that pair.
export type ToolDescriptor = {
  name: string;
  // `readOnly` means exactly one thing: the tool writes no file in the workspace tree. It is the
  // single predicate behind both the TS_MCP_READONLY listTools() filter (tools/catalog.ts) and the
  // write refusal (core/read-only.ts), and it is what server.ts maps onto the MCP `readOnlyHint`.
  // Session-state setup and teardown are deliberately read-only under that definition:
  // `workspace_load` spawns a worker and mutates the registry, `workspace_close` kills one and
  // deletes the in-memory EditStore — neither touches a file on disk, and marking either one a
  // writer would hide it from read-only sessions (leaving workers unkillable) for no protocol gain.
  // A tool that is honestly destructive to files is named `*_apply` / `apply_*` / `revert_*` and
  // sets `readOnly: false`; the structural guard enforces that naming both ways.
  readOnly: boolean;
  description: string;
  inputSchema: ZodRawShape;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  run: (rt: Runtime, args: any) => unknown | Promise<unknown>;
};

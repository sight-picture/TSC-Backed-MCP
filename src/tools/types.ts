import type { ZodRawShape } from 'zod';
import type { Runtime } from '../host/runtime.js';

// One descriptor per MCP tool. `name` and `readOnly` stay adjacent and literal: the structural
// guard (test/structural) discovers tools by scanning src/tools for exactly that pair.
export type ToolDescriptor = {
  name: string;
  // `readOnly` means exactly one thing: the tool writes no file in the workspace tree. It has two
  // consumers, both advertisement rather than enforcement — listTools() hides non-read-only tools
  // when isReadOnlyEnv() says so (tools/catalog.ts), and server.ts maps it onto the MCP
  // `readOnlyHint`/`destructiveHint`. It does NOT gate writing: the refusal lives at the FileWriter
  // chokepoint (host/file-writer.ts -> isReadOnlyEnv(), core/read-only.ts) and never consults a
  // descriptor, so mislabelling a tool here cannot make a write succeed that would otherwise fail.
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

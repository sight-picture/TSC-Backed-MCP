import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, type CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { listTools } from '../tools/catalog.js';
import { createApplyIo } from '../tools/apply-io.js';
import { SERVER_NAME, SERVER_VERSION } from '../tools/server-info.js';
import type { ToolDescriptor } from '../tools/types.js';
import { Runtime } from './runtime.js';
import { WorkerRemoteError } from './supervisor.js';
import { WorkspaceRegistryError } from '../core/workspace-registry.js';

export { listTools };

function errorText(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  // Worker-origin failures and workspace-resolution failures carry a stable code the client can
  // branch on; other host-thrown errors have none and keep their previous text exactly. Matched by
  // class, not by a `code` property: Node's own fs/IPC errors carry an unrelated string `code`
  // (ENOENT, EPIPE, ...).
  const suffix = e instanceof WorkerRemoteError || e instanceof WorkspaceRegistryError ? ` [${e.code}]` : '';
  return `${e.name}: ${e.message}${suffix}`;
}

function errorResult(text: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text }] };
}

// Mirrors the SDK's own zod-issue formatting (zod-compat getParseErrorMessage) so a wrong-type
// argument reads exactly as it did before this server took over tools/call.
function issueText(issues: readonly z.core.$ZodIssue[]): string {
  return issues
    .map((i) => {
      if (i.path.length === 0) return i.message;
      const at = i.path.reduce<string>((acc, seg, n) => (n === 0 ? String(seg) : typeof seg === 'number' ? `${acc}[${seg}]` : `${acc}.${String(seg)}`), '');
      return `${i.message} at ${at}`;
    })
    .join('\n');
}

type Registered = {
  shape: ToolDescriptor['inputSchema'];
  schema: z.ZodObject<ToolDescriptor['inputSchema']>;
  invoke: (args: unknown) => Promise<CallToolResult>;
};

export function createServer(runtime: Runtime = new Runtime(createApplyIo)): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  const registered = new Map<string, Registered>();
  for (const t of listTools()) {
    const invoke = async (args: unknown): Promise<CallToolResult> => {
      try {
        const out = await t.run(runtime, args);
        return { content: [{ type: 'text' as const, text: JSON.stringify(out) }] };
      } catch (e) {
        // Tool failures are results, not protocol errors: the model must be able to read them.
        return errorResult(errorText(e));
      }
    };
    server.registerTool(
      t.name,
      {
        description: t.description,
        inputSchema: t.inputSchema,
        // Closed world: every tool acts only on the local workspace through its own compiler, never
        // an external system. openWorldHint defaults to true in the MCP spec, so it must be explicit.
        // idempotentHint is left unset: it is meaningless for read-only tools, and false is correct
        // for the writers (a second apply or revert is not a no-op).
        annotations: { readOnlyHint: t.readOnly, destructiveHint: !t.readOnly, openWorldHint: false },
      },
      invoke,
    );
    registered.set(t.name, { shape: t.inputSchema, schema: z.object(t.inputSchema), invoke });
  }

  // McpServer still owns registration and tools/list (the advertised schemas are unchanged), but
  // tools/call is replaced. The SDK validates arguments with a STRIPPING z.object, so an undeclared
  // key (a misspelled `filter` for `only`, `limit` for `cap`) is silently dropped and the call
  // succeeds with the argument ignored. A strict/loose schema would reject it, but it also adds
  // `additionalProperties` to every advertised tool schema, which the tools/list byte ceiling does
  // not allow. So unknown keys are rejected here against the RAW arguments, before parsing.
  // setRequestHandler replaces the SDK handler; Server still re-validates the result. Task
  // augmentation, outputSchema and per-tool enable/disable are bypassed — no tool here uses them.
  server.server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const name = request.params.name;
    const reg = registered.get(name);
    if (!reg) return errorResult(`Tool ${name} not found`);
    const raw: Record<string, unknown> = request.params.arguments ?? {};
    const unknown = Object.keys(raw).filter((k) => !Object.hasOwn(reg.shape, k));
    if (unknown.length > 0) {
      return errorResult(`InvalidArgument: unknown argument(s) ${unknown.join(', ')} for ${name}; valid: ${Object.keys(reg.shape).join(', ')}`);
    }
    const parsed = await reg.schema.safeParseAsync(raw);
    if (!parsed.success) {
      return errorResult(`Input validation error: Invalid arguments for tool ${name}: ${issueText(parsed.error.issues)}`);
    }
    return reg.invoke(parsed.data);
  });

  server.server.onclose = () => runtime.dispose();
  return server;
}

export async function main(): Promise<void> {
  const runtime = new Runtime(createApplyIo);
  const server = createServer(runtime);
  const shutdown = (): void => {
    runtime.dispose();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  await server.connect(new StdioServerTransport());
}

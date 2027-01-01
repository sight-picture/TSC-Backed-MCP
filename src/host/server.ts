import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { getParseErrorMessage } from '@modelcontextprotocol/sdk/server/zod-compat.js';
import { CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError, type CallToolResult, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { listTools } from '../tools/catalog.js';
import { createApplyIo } from '../tools/apply-io.js';
import { toWireInputSchema } from '../tools/schema.js';
import { SERVER_INSTRUCTIONS, SERVER_NAME, SERVER_VERSION } from '../tools/server-info.js';
import type { ToolDescriptor } from '../tools/types.js';
import { Runtime } from './runtime.js';
import { runCancelable } from './request-cancellation.js';
import { WorkerRemoteError } from './supervisor.js';
import { WorkspaceRegistryError } from '../core/workspace-registry.js';
import { echo } from '../core/request-errors.js';
import { errorCodeOf } from '../core/error-codes.js';

export { listTools };

// Translate canonical parameter failures before the SDK invokes our handler. Keep the SDK's
// parameter schema (including metadata/task validation and stripping), never substitute defaults.
const ProtocolCallToolRequestSchema = CallToolRequestSchema.extend({
  params: CallToolRequestSchema.shape.params.catch(() => {
    throw new McpError(ErrorCode.InvalidParams, 'Invalid tools/call parameters; expected name and optional object arguments.');
  }),
});

function errorText(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  // Worker-origin and workspace-resolution failures carry their code; any other error gets the one
  // core/error-codes.ts maps its class name to, and keeps its bare text when there is none. Carried
  // codes are matched by class, not by a `code` property: Node's own fs/IPC errors carry an
  // unrelated string `code` (ENOENT, EPIPE, ...).
  const code = e instanceof WorkerRemoteError || e instanceof WorkspaceRegistryError ? e.code : errorCodeOf(e);
  const suffix = code === 'Unknown' && !(e instanceof WorkerRemoteError) ? '' : ` [${code}]`;
  return `${e.name}: ${e.message}${suffix}`;
}

function errorResult(text: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text }] };
}

type Registered = {
  workerKind: string | undefined;
  // The tools/list entry, built once: registration order is the advertised order.
  listed: Tool;
  shape: ToolDescriptor['inputSchema'];
  schema: z.ZodObject<ToolDescriptor['inputSchema']>;
  invoke: (args: unknown) => Promise<CallToolResult>;
};

export function createServer(runtime: Runtime = new Runtime(createApplyIo)): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION }, { instructions: SERVER_INSTRUCTIONS });
  const registered = new Map<string, Registered>();
  const accepted = new Set<Promise<CallToolResult>>();
  let closing = false;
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
    // Closed world: every tool acts only on the local workspace through its own compiler, never an
    // external system. openWorldHint defaults to true in the MCP spec, so it must be explicit.
    // idempotentHint is left unset: it is meaningless for read-only tools, and false is correct for
    // the writers (a second apply or revert is not a no-op).
    const annotations = { readOnlyHint: t.readOnly, destructiveHint: !t.readOnly, openWorldHint: false };
    server.registerTool(t.name, { description: t.description, inputSchema: t.inputSchema, annotations }, invoke);
    registered.set(t.name, {
      workerKind: 'workerKind' in t && typeof t.workerKind === 'string' ? t.workerKind : undefined,
      listed: { name: t.name, description: t.description, inputSchema: toWireInputSchema(t.inputSchema), annotations },
      shape: t.inputSchema,
      schema: z.object(t.inputSchema),
      invoke,
    });
  }

  // McpServer still owns registration (it declares the tools capability), but both tool handlers are
  // replaced. setRequestHandler must run AFTER the registerTool loop: the first registerTool installs
  // the SDK handlers and asserts none exists yet, so an earlier override would make it throw.
  //
  // tools/list: the SDK's list sends lossless overhead on every tool — a `$schema` dialect URI, the
  // safe-integer bounds zod's `.int()` emits, and `execution: {taskSupport: "forbidden"}`, which the
  // spec treats exactly like an absent field. toWireInputSchema drops the first two; the entries
  // below never carry the third. Descriptions and annotations are unchanged. Every tool is always
  // enabled, so the SDK's per-tool enabled filter has nothing to skip.
  const listed = [...registered.values()].map((r) => r.listed);
  server.server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: listed }));

  // tools/call: the SDK validates arguments with a STRIPPING z.object, so an undeclared
  // key (a misspelled `filter` for `only`, `limit` for `cap`) is silently dropped and the call
  // succeeds with the argument ignored. Unknown keys are rejected here against the RAW arguments,
  // before parsing, so the refusal can name the valid keys; the advertised schemas stay free of
  // `additionalProperties` (bytes the tools/list ceiling would pay on every tool).
  // setRequestHandler replaces the SDK handler; Server still re-validates the result. Task
  // augmentation, outputSchema and per-tool enable/disable are bypassed — no tool here uses them.
  server.server.setRequestHandler(ProtocolCallToolRequestSchema, (request, extra) => {
    if (closing) throw new McpError(ErrorCode.InternalError, 'Server is closing.');
    // Register before parsing or invocation can suspend. This promise owns the entire call,
    // including apply verification/rollback and Runtime's final worker pin synchronization.
    const operation = Promise.resolve().then(async (): Promise<CallToolResult> => {
      const name = request.params.name;
      const reg = registered.get(name);
      if (!reg) throw new McpError(ErrorCode.InvalidParams, `Tool ${JSON.stringify(echo(name))} not found; call tools/list for available tools.`);
      const raw: Record<string, unknown> = request.params.arguments ?? {};
      const unknown = Object.keys(raw).filter((k) => !Object.hasOwn(reg.shape, k));
      if (unknown.length > 0) {
        return errorResult(`InvalidArgument: unknown argument(s) ${unknown.join(', ')} for ${name}; valid: ${Object.keys(reg.shape).join(', ')}`);
      }
      const invoke = async () => {
        const parsed = await reg.schema.safeParseAsync(raw);
        if (!parsed.success) {
          return errorResult(`Input validation error: Invalid arguments for tool ${name}: ${getParseErrorMessage(parsed.error)}`);
        }
        return reg.invoke(parsed.data);
      };
      return reg.workerKind ? runCancelable(reg.workerKind, extra.signal, () => closing, invoke) : invoke();
    });
    accepted.add(operation);
    // Both branches fulfill: a rejected protocol call must not create an unhandled finally chain.
    void operation.then(() => accepted.delete(operation), () => accepted.delete(operation));
    return operation;
  });

  server.server.onclose = () => {
    if (closing) return;
    closing = true;
    // SDK onclose is void; own the drain separately from server.close(), which cannot await it.
    void Promise.allSettled([...accepted])
      .then(() => runtime.dispose())
      .catch((error: unknown) => console.error('Server shutdown failed:', error));
  };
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
  const end = (): void => {
    void server.close().catch((error: unknown) => console.error('Server EOF close failed:', error));
  };
  process.stdin.once('end', end);
  try {
    await server.connect(new StdioServerTransport());
  } catch (error) {
    process.stdin.removeListener('end', end);
    throw error;
  }
}

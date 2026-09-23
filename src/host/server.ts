import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { listTools } from '../tools/catalog.js';
import { createApplyIo } from '../tools/apply-io.js';
import { SERVER_NAME, SERVER_VERSION } from '../tools/server-info.js';
import { Runtime } from './runtime.js';
import { WorkerRemoteError } from './supervisor.js';

export { listTools };

function errorText(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  // A worker-origin failure carries a stable code the client can branch on; host-thrown errors
  // have none and keep their previous text exactly. Matched by class, not by a `code` property:
  // Node's own fs/IPC errors carry an unrelated string `code` (ENOENT, EPIPE, ...).
  const suffix = e instanceof WorkerRemoteError ? ` [${e.code}]` : '';
  return `${e.name}: ${e.message}${suffix}`;
}

export function createServer(runtime: Runtime = new Runtime(createApplyIo)): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  for (const t of listTools()) {
    server.registerTool(
      t.name,
      {
        description: t.description,
        inputSchema: t.inputSchema,
        annotations: { readOnlyHint: t.readOnly, destructiveHint: !t.readOnly },
      },
      async (args: unknown) => {
        try {
          const out = await t.run(runtime, args);
          return { content: [{ type: 'text' as const, text: JSON.stringify(out) }] };
        } catch (e) {
          // Tool failures are results, not protocol errors: the model must be able to read them.
          return { isError: true, content: [{ type: 'text' as const, text: errorText(e) }] };
        }
      },
    );
  }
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

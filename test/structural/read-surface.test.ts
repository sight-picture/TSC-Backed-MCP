import { describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { SPINE_TOOLS } from '../../src/tools/catalog.js';
import { createApplyIo } from '../../src/tools/apply-io.js';
import { createServer } from '../../src/host/server.js';
import { Runtime } from '../../src/host/runtime.js';
import { registeredKinds } from '../../src/worker/handlers.js';
import { srcFiles, stripComments, throwsBareError } from './scan.js';

// Agent-cost guards for the read surface (S1 design, "tools/list budget" and "Structural guards").

const DESCRIPTION_LIMIT = 400;
// The serialized tools/list result exactly as a client receives it, for the full (writable) surface.
// Every tool schema is paid for in every agent session; this only ever goes DOWN without operator
// sign-off. Re-baselined 2026-09-24 with operator sign-off from a hand-built mirror (23800, which
// did not match the SDK's serialization) to the measured wire payload including
// `openWorldHint: false` on every tool.
const TOOLS_LIST_BYTES_CEILING = 24446;

// Measured through the real server and SDK client, not a reconstruction: the SDK chooses the JSON
// Schema dialect and adds per-tool fields (`execution`), and annotations come from server.ts, so a
// mirror silently misses changes to either.
async function toolsListBytes(): Promise<{ bytes: number; count: number }> {
  const saved = process.env.TS_MCP_READONLY;
  delete process.env.TS_MCP_READONLY; // the full surface, writers included, is the budgeted payload
  const runtime = new Runtime(createApplyIo);
  const server = createServer(runtime);
  const client = new Client({ name: 'read-surface', version: '0.0.0' });
  try {
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    await client.connect(clientSide);
    const { tools } = await client.listTools();
    return { bytes: Buffer.byteLength(JSON.stringify(tools), 'utf8'), count: tools.length };
  } finally {
    await client.close();
    await server.close();
    runtime.dispose();
    if (saved === undefined) delete process.env.TS_MCP_READONLY;
    else process.env.TS_MCP_READONLY = saved;
  }
}

describe('scanner sanity: throwsBareError sees real violations', () => {
  it('flags `throw new Error(...)` however it is spaced', () => {
    expect(throwsBareError("throw new Error('x');")).toBe(true);
    expect(throwsBareError('throw   new  Error (`x`)')).toBe(true);
  });

  it('does not flag a named error class, a non-throw `new Error`, or a commented-out throw', () => {
    expect(throwsBareError("throw new InvalidArgumentError('x');")).toBe(false);
    expect(throwsBareError("const e = new Error('x'); return e;")).toBe(false);
    expect(throwsBareError(stripComments("// throw new Error('x');\nconst a = 1;"))).toBe(false);
  });
});

describe('structural: tool descriptions are budgeted', () => {
  it(`every description is at most ${DESCRIPTION_LIMIT} characters`, () => {
    const over = SPINE_TOOLS.filter((t) => t.description.length > DESCRIPTION_LIMIT).map((t) => `${t.name} (${t.description.length})`);
    expect(over).toEqual([]);
  });

  it('the serialized tools/list, as a client receives it, stays under the ceiling', async () => {
    const { bytes, count } = await toolsListBytes();
    expect(count, 'measured a partial surface').toBe(SPINE_TOOLS.length);
    expect(bytes).toBeLessThanOrEqual(TOOLS_LIST_BYTES_CEILING);
  });
});

describe('structural: every worker kind is served by exactly one tool, and every tool kind has a handler', () => {
  it('the kinds declared by tool descriptors are unique and equal the registry', () => {
    const declared = SPINE_TOOLS.flatMap((t) => {
      const kind = (t as { workerKind?: string }).workerKind;
      return kind ? [kind] : [];
    });
    expect(new Set(declared).size, 'two tools declare the same workerKind').toBe(declared.length);
    expect([...declared].sort()).toEqual(registeredKinds());
  });
});

describe('structural: worker handlers throw named errors only', () => {
  const handlers = srcFiles().filter((f) => f.file.replace(/\\/g, '/').startsWith('src/worker/handlers/'));

  it('the scan is not vacuous: it covers every handler group', () => {
    const names = handlers.map((f) => f.file.replace(/\\/g, '/').split('/').pop());
    for (const must of ['navigation.ts', 'symbols.ts', 'hierarchy.ts', 'diagnostics.ts', 'structure.ts', 'edits.ts', 'queries.ts']) {
      expect(names, must).toContain(must);
    }
  });

  it('no handler module contains `throw new Error(`', () => {
    expect(handlers.filter((f) => throwsBareError(f.code)).map((f) => f.file)).toEqual([]);
  });
});

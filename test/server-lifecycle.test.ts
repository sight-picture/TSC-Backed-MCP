import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { createServer, main } from '../src/host/server.js';
import { Runtime } from '../src/host/runtime.js';
import { loadUndoState } from '../src/host/undo-store.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import * as catalog from '../src/tools/catalog.js';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

let root: string;
let state: string;
let runtime: Runtime;
let server: ReturnType<typeof createServer>;
let client: Client;
let transport: InMemoryTransport;
const releases: (() => void)[] = [];
const operations: Promise<unknown>[] = [];

beforeEach(() => {
  root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-lifecycle-'));
  cpSync(resolve('test/fixtures/flat'), root, { recursive: true });
  state = mkdtempSync(join(tmpdir(), 'tsc-lifecycle-'));
  vi.stubEnv('TS_MCP_STATE_DIR', state);
  vi.stubEnv('TS_MCP_READONLY', '0');
  runtime = new Runtime(createApplyIo);
});

afterEach(async () => {
  for (const release of releases.splice(0)) release();
  await Promise.allSettled(operations.splice(0));
  vi.restoreAllMocks();
  await client?.close();
  await server?.close();
  runtime.dispose();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
  rmSync(state, { recursive: true, force: true });
});

async function connect() {
  server = createServer(runtime);
  client = new Client({ name: 'lifecycle', version: '1' });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  transport = serverSide;
  await server.connect(serverSide);
  await client.connect(clientSide);
}

function gate() {
  const entered = deferred();
  const release = deferred();
  releases.push(release.resolve);
  return { entered, release };
}

function observeDisposal() {
  const disposed = deferred();
  const dispose = runtime.dispose.bind(runtime);
  const spy = vi.spyOn(runtime, 'dispose').mockImplementation(() => {
    dispose();
    disposed.resolve();
  });
  return { disposed, spy };
}

// Closing rejects the client's reply wait; the server operation is observed independently.
function callWithoutReply(name: string, args: Record<string, unknown>) {
  const request = client.callTool({ name, arguments: args }).catch((error: unknown) => error);
  operations.push(request);
}

it('keeps unmapped host errors verbatim without a code suffix', async () => {
  vi.spyOn(runtime, 'list').mockImplementationOnce(() => { throw new Error('list failed'); });
  await connect();
  const result = await client.callTool({ name: 'workspace_list', arguments: {} });
  expect(result.isError).toBe(true);
  expect(result.content).toEqual([{ type: 'text', text: 'Error: list failed' }]);
});

function cancel(requestId: number | string) {
  transport.onmessage?.({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId } });
}

describe('explicit cancellation', () => {
  it('releases a successful worker preview cancelled before staging and drains pin sync on EOF', async () => {
    await runtime.load(join(root, 'tsconfig.json'));
    await connect();
    const held = gate();
    const disposal = observeDisposal();
    const request = runtime.supervisor.request.bind(runtime.supervisor);
    const calls = vi.spyOn(runtime.supervisor, 'request').mockImplementation(async (ws, req) => {
      const result = await request(ws, req);
      if (req.kind === 'renamePreview') {
        held.entered.resolve();
        await held.release.promise;
      }
      return result;
    });
    transport.onmessage?.({ jsonrpc: '2.0', id: 'preview', method: 'tools/call', params: {
      name: 'rename_preview', arguments: { file: 'src/index.ts', line: 1, text: 'greet', newName: 'salute' },
    } });
    await held.entered.promise;
    cancel('preview');
    await new Promise<void>((resolve) => setImmediate(resolve));
    await client.close();
    expect(disposal.spy).not.toHaveBeenCalled();
    held.release.resolve();
    await disposal.disposed.promise;
    expect(calls.mock.calls.at(-1)?.[1]).toMatchObject({ kind: 'retainEdits', editIds: [], pendingSequences: [] });
  });

  it.each([77, 'job'])('stops cold diagnostics in the worker without replying to %s', async (id) => {
    const files = Array.from({ length: 500 }, (_, i) => 'src/cold' + i + '.ts');
    for (const file of files) writeFileSync(join(root, file), 'export const n = 1;');
    writeFileSync(join(root, 'tsconfig.json'), JSON.stringify({ files }));
    await runtime.load(join(root, 'tsconfig.json'));
    await connect();
    const sent = vi.spyOn(transport, 'send');
    const entered = deferred();
    const request = runtime.supervisor.request.bind(runtime.supervisor);
    let terminal!: Promise<unknown>;
    vi.spyOn(runtime.supervisor, 'request').mockImplementation((ws, req) => {
      const result = request(ws, req);
      if (req.kind === 'workspaceDiagnostics') {
        terminal = result;
        entered.resolve();
      }
      return result;
    });
    transport.onmessage?.({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'workspace_diagnostics' } });
    await entered.promise;
    cancel(id);
    cancel('unknown');
    const status = client.callTool({ name: 'workspace_status', arguments: { workspaceId: 'ws_1' } });
    const [result, followup] = await Promise.allSettled([terminal, status]);
    expect(result).toMatchObject({ status: 'rejected', reason: { remoteName: 'AbortError' } });
    expect(followup.status).toBe('fulfilled');
    expect((await status).isError).toBeFalsy();
    cancel(id);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(runtime.supervisor.pendingCount('ws_1')).toBe(0);
    expect(sent.mock.calls.map(([msg]) => 'id' in msg && msg.id)).toEqual([expect.any(Number)]);
  });
});

describe('server graceful closure', () => {
  it.each([['salute', false], ['greeting', false], ['greeting', true]] as const)(
    'finishes verification and persistence before disposal (%s, cancel=%s)', async (newName, cancelling) => {
    const config = join(root, 'tsconfig.json');
    const file = join(root, 'src/index.ts');
    const before = readFileSync(file, 'utf8');
    await runtime.load(config);
    const preview = await runtime.renamePreview({ workspaceId: 'ws_1', file, line: 1, text: 'greet', newName });
    const held = gate();
    const completed: string[] = [];
    const request = runtime.supervisor.request.bind(runtime.supervisor);
    vi.spyOn(runtime.supervisor, 'request').mockImplementation(async (id, req) => {
      if (req.kind === 'diagnostics') {
        held.entered.resolve();
        await held.release.promise;
      }
      const result = await request(id, req);
      completed.push(String(req.kind));
      return result;
    });
    let outcome: Awaited<ReturnType<Runtime['renameApplyWithVerify']>> | undefined;
    const apply = runtime.renameApplyWithVerify.bind(runtime);
    vi.spyOn(runtime, 'renameApplyWithVerify').mockImplementation((args) => {
      const operation = apply(args).then((value) => { outcome = value; return value; });
      operations.push(operation);
      return operation;
    });
    const disposal = observeDisposal();
    await connect();
    const args = { workspaceId: 'ws_1', editId: preview.editId };
    if (cancelling) {
      transport.onmessage?.({ jsonrpc: '2.0', id: 'apply', method: 'tools/call', params: {
        name: 'apply_with_verify', arguments: args,
      } });
    } else callWithoutReply('apply_with_verify', args);
    await held.entered.promise;
    if (cancelling) {
      cancel('apply');
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    expect(readFileSync(file, 'utf8')).toContain('export function ' + newName + '(');
    expect(loadUndoState(config)?.records).toHaveLength(1);
    await client.close();
    expect(disposal.spy).not.toHaveBeenCalled();
    expect(runtime.supervisor.has('ws_1')).toBe(true);
    held.release.resolve();
    await disposal.disposed.promise;
    expect(outcome).toMatchObject({ reverted: newName === 'greeting', warnings: [] });
    expect(readFileSync(file, 'utf8')).toBe(newName === 'greeting' ? before : before.replaceAll('greet(', 'salute('));
    expect(loadUndoState(config)).toMatchObject({ seq: 1 });
    expect(loadUndoState(config)?.records).toHaveLength(newName === 'greeting' ? 0 : 1);
    expect(completed).toEqual(newName === 'greeting'
      ? ['invalidate', 'diagnostics', 'invalidate', 'retainEdits']
      : ['invalidate', 'diagnostics', 'retainEdits']);
    expect(runtime.supervisor.has('ws_1')).toBe(false);
    await server.close();
    transport.onclose?.();
    expect(disposal.spy).toHaveBeenCalledTimes(1);
  });

  it('drains accepted startup before disposing its newly registered worker', async () => {
    const held = gate();
    const spawn = runtime.supervisor.spawn.bind(runtime.supervisor);
    vi.spyOn(runtime.supervisor, 'spawn').mockImplementation(async (...args) => {
      held.entered.resolve();
      await held.release.promise;
      return spawn(...args);
    });
    let loaded = false;
    const load = runtime.load.bind(runtime);
    vi.spyOn(runtime, 'load').mockImplementation((path) => {
      const operation = load(path).then((value) => { loaded = true; return value; });
      operations.push(operation);
      return operation;
    });
    const disposal = observeDisposal();
    await connect();
    callWithoutReply('workspace_load', { path: join(root, 'tsconfig.json') });
    await held.entered.promise;
    await client.close();
    expect(disposal.spy).not.toHaveBeenCalled();
    held.release.resolve();
    await disposal.disposed.promise;
    expect(loaded).toBe(true);
    expect(runtime.list()).toEqual([expect.objectContaining({ running: false })]);
    expect(disposal.spy).toHaveBeenCalledTimes(1);
  });

  it('counts acceptance during asynchronous input parsing, before invocation', async () => {
    const held = gate();
    const run = vi.fn(() => ({ done: true }));
    vi.spyOn(catalog, 'listTools').mockReturnValue([{
      name: 'held_parse', description: 'Test async parsing', readOnly: true,
      inputSchema: { value: z.string().refine(async () => {
        held.entered.resolve();
        await held.release.promise;
        return true;
      }) }, run,
    }]);
    const disposal = observeDisposal();
    await connect();
    callWithoutReply('held_parse', { value: 'ok' });
    await held.entered.promise;
    await client.close();
    expect(disposal.spy).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
    held.release.resolve();
    await disposal.disposed.promise;
    expect(run).toHaveBeenCalledTimes(1);
    expect(disposal.spy).toHaveBeenCalledTimes(1);
  });

  it('seals admission before queued handler entry and disposes only once', async () => {
    const list = vi.spyOn(runtime, 'list');
    const disposal = observeDisposal();
    await connect();
    // Public transport delivery queues SDK dispatch in a microtask. Close in the same turn.
    transport.onmessage?.({ jsonrpc: '2.0', id: 100, method: 'tools/call', params: { name: 'workspace_list' } });
    transport.onclose?.();
    transport.onclose?.();
    await disposal.disposed.promise;
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(list).not.toHaveBeenCalled();
    expect(disposal.spy).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['unknown', 'no_such_tool', {}, 'protocol'],
    ['unknown argument', 'workspace_list', { extra: true }, 'result'],
    ['invalid input', 'workspace_load', { path: 1 }, 'result'],
    ['business failure', 'workspace_load', { path: 'relative' }, 'result'],
    ['success', 'workspace_list', {}, 'success'],
  ] as const)('settles %s calls before repeated close', async (_label, name, args, expected) => {
    const disposal = observeDisposal();
    await connect();
    if (expected === 'protocol') {
      await expect(client.callTool({ name, arguments: args })).rejects.toMatchObject({ code: ErrorCode.InvalidParams });
    } else {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError === true).toBe(expected === 'result');
    }
    await client.close();
    await disposal.disposed.promise;
    transport.onclose?.();
    await server.close();
    expect(disposal.spy).toHaveBeenCalledTimes(1);
  });
});

describe('CLI shutdown wiring', () => {
  // main installs process listeners. Exercise only the listeners added by this invocation and
  // remove them even on failure; do not emit signals or stdin events into the Vitest process.
  function ownListeners() {
    const ends = process.stdin.listeners('end');
    const signals = new Map(['SIGINT', 'SIGTERM'].map((signal) => [signal, process.listeners(signal)]));
    releases.push(() => {
      for (const listener of process.stdin.listeners('end')) if (!ends.includes(listener)) process.stdin.removeListener('end', listener);
      for (const [signal, previous] of signals) {
        for (const listener of process.listeners(signal)) if (!previous.includes(listener)) process.removeListener(signal, listener);
      }
    });
    return { ends, signals };
  }

  it('removes the EOF listener when connect rejects', async () => {
    const { ends } = ownListeners();
    const failure = new Error('connect failed');
    vi.spyOn(McpServer.prototype, 'connect').mockRejectedValue(failure);
    await expect(main()).rejects.toBe(failure);
    expect(process.stdin.listeners('end')).toEqual(ends);
  });

  it('owns EOF close rejection and retains forced signal disposal', async () => {
    const { ends, signals } = ownListeners();
    vi.spyOn(McpServer.prototype, 'connect').mockResolvedValue();
    const failure = new Error('close failed');
    const close = vi.spyOn(McpServer.prototype, 'close').mockRejectedValue(failure);
    const logged = deferred();
    const log = vi.spyOn(console, 'error').mockImplementation(() => logged.resolve());
    const dispose = vi.spyOn(Runtime.prototype, 'dispose').mockImplementation(() => undefined);
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => { throw new Error('test exit'); });
    await main();
    const end = process.stdin.listeners('end').find((listener) => !ends.includes(listener))!;
    end();
    await logged.promise;
    expect(close).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith('Server EOF close failed:', failure);
    expect(dispose).not.toHaveBeenCalled();
    for (const [signal, previous] of signals) {
      const forced = process.listeners(signal).find((listener) => !previous.includes(listener))!;
      expect(() => forced()).toThrow('test exit');
    }
    expect(dispose).toHaveBeenCalledTimes(2);
    expect(exit).toHaveBeenNthCalledWith(1, 0);
    expect(exit).toHaveBeenNthCalledWith(2, 0);
  });

  it('reports a failed graceful disposal without an unhandled rejection or retry', async () => {
    const failure = new Error('dispose failed');
    const dispose = vi.spyOn(runtime, 'dispose').mockImplementation(() => { throw failure; });
    const logged = deferred();
    const log = vi.spyOn(console, 'error').mockImplementation(() => logged.resolve());
    await connect();
    await client.close();
    await logged.promise;
    transport.onclose?.();
    expect(log).toHaveBeenCalledWith('Server shutdown failed:', failure);
    expect(dispose).toHaveBeenCalledTimes(1);
    dispose.mockRestore();
  });
});

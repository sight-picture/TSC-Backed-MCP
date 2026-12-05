import { createHash } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { PassThrough, type Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { afterEach, expect, it, vi } from 'vitest';
import { TsResolutionError } from '../src/compiler/resolve-typescript.js';
import { errorCodeOf } from '../src/core/error-codes.js';
import { pathKey } from '../src/core/paths.js';
import {
  LspClient,
  LspMethodNotFoundError,
  LspProtocolError,
  LspResponseError,
  LspTimeoutError,
  LspTransportClosedError,
  normalizeLspFileUri,
} from '../src/lsp/client.js';
import { resolveNativeTypeScript, spawnNativeTypeScript, type NativeTsProcess } from '../src/lsp/native-tsc.js';

vi.mock(import('../src/lsp/native-tsc.js'), async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, spawnNativeTypeScript: vi.fn(actual.spawnNativeTypeScript) };
});

const PINNED_VERSION = '7.1.1-rc';
const fixtures = resolve('test/fixtures/flat');
const nativeModules = resolve('test/fixtures/native-lsp/node_modules');
const platformName = `@typescript/typescript-${process.platform}-${process.arch}`;
const compiledName = process.platform === 'win32' ? 'tsc.exe' : 'tsc';
const tempRoots = new Map<string, { reaped: boolean } | undefined>();
const clients = new Set<LspClient>();

afterEach(async () => {
  vi.useRealTimers();
  const outcomes = await Promise.allSettled(Array.from(clients, (client) => client.close()));
  const failures: unknown[] = outcomes.flatMap((outcome) => outcome.status === 'rejected' ? [outcome.reason] : []);
  clients.clear();
  vi.mocked(spawnNativeTypeScript).mockReset();
  for (const [root, owned] of tempRoots) {
    if (owned && !owned.reaped) {
      failures.push(new Error(`Native child was not reaped. Fixture left for stale-scratch purge: ${root}`));
      continue;
    }
    try {
      rmSync(root, { recursive: true, force: true });
    } catch (error) {
      failures.push(error);
    }
  }
  tempRoots.clear();
  if (failures.length) throw new AggregateError(failures, 'Could not clean up LSP test fixtures');
});

interface Message {
  id?: number | string;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string };
}

function frame(message: Message): Buffer {
  const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...message }));
  return Buffer.concat([Buffer.from(`Content-Length: ${body.byteLength}\r\n\r\n`), body]);
}

function watchFrames(stream: Readable, receive: (message: Message) => void): void {
  let unread = Buffer.alloc(0);
  stream.on('data', (chunk: Buffer) => {
    unread = Buffer.concat([unread, chunk]);
    for (;;) {
      const divider = unread.indexOf('\r\n\r\n');
      if (divider < 0) return;
      const size = Number(/^Content-Length: (\d+)/i.exec(unread.subarray(0, divider).toString('ascii'))?.[1]);
      if (!Number.isInteger(size) || size <= 0) throw new Error('Expected a Content-Length frame');
      const end = divider + 4 + size;
      if (unread.length < end) return;
      const message = JSON.parse(unread.subarray(divider + 4, end).toString('utf8')) as Message;
      unread = unread.subarray(end);
      receive(message);
    }
  });
}

class Peer extends EventEmitter {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly received: Message[] = [];
  exitOnNotification = true;
  readonly kill = vi.fn(() => {
    this.finish(null, 'SIGKILL');
    return true;
  });

  constructor(init: unknown = { capabilities: {}, serverInfo: { version: PINNED_VERSION } }) {
    super();
    watchFrames(this.stdin, (message) => {
      this.received.push(message);
      if (message.method === 'initialize') this.reply(message, init);
      if (message.method === 'exit' && this.exitOnNotification) this.finish(1, null);
    });
    vi.mocked(spawnNativeTypeScript).mockReturnValueOnce({
      child: this as unknown as NativeTsProcess['child'],
      version: PINNED_VERSION,
    });
  }

  finish(code: number | null, signal: NodeJS.Signals | null): void {
    this.emit('exit', code, signal);
    this.emit('close', code, signal);
    this.stdin.end();
    this.stdout.end();
    this.stderr.end();
  }

  call(method: string): Message {
    const message = this.received.find((request) => request.method === method);
    if (!message) throw new Error(`Expected client message ${method}`);
    return message;
  }

  send(...messages: Message[]): void {
    this.stdout.write(Buffer.concat(messages.map(frame)));
  }

  reply(request: Message, result: unknown): void {
    this.send({ id: request.id, result });
  }
}

async function startClient(root = fixtures): Promise<LspClient> {
  const client = await LspClient.start(root);
  clients.add(client);
  return client;
}

async function closeThroughPeer(client: LspClient, peer: Peer): Promise<void> {
  const close = client.close();
  await Promise.resolve();
  peer.reply(peer.call('shutdown'), null);
  await close;
}

function makeTempRoot(): string {
  const root = mkdtempSync(resolve('test/fixtures/.tmp-lsp-'));
  tempRoots.set(root, undefined);
  return root;
}

function writeManifest(root: string, name: string, manifest: object): string {
  const packageDir = join(root, 'node_modules', name);
  mkdirSync(packageDir, { recursive: true });
  writeFileSync(join(packageDir, 'package.json'), JSON.stringify(manifest));
  return packageDir;
}

function snapshot(root: string): string[] {
  return readdirSync(root, { withFileTypes: true, recursive: true }).map((entry) => {
    const path = join(entry.parentPath, entry.name);
    const digest = entry.isFile() ? createHash('sha256').update(readFileSync(path)).digest('hex') : '';
    return `${relative(root, path)}:${digest}`;
  }).sort();
}

it('negotiates UTF-16 and disables acquisition and external code before document traffic', async () => {
  const peer = new Peer();
  const client = await startClient();
  expect(client.version).toBe(PINNED_VERSION);
  expect(client.positionEncoding).toBe('utf-16');
  expect(peer.received.map((message) => message.method)).toEqual(['initialize', 'initialized']);
  expect(peer.call('initialize').params).toEqual({
    processId: process.pid,
    rootUri: pathToFileURL(fixtures).href,
    workspaceFolders: [{ uri: pathToFileURL(fixtures).href, name: 'flat' }],
    capabilities: { general: { positionEncodings: ['utf-16'] } },
    initializationOptions: {
      runExternalCode: false,
      userPreferences: { tsserver: { automaticTypeAcquisition: { enabled: false } } },
    },
  });
  await client.notify('textDocument/didOpen', { textDocument: { uri: pathToFileURL(join(fixtures, 'src/index.ts')).href } });
  expect(peer.received.map((message) => message.method)).toEqual(['initialize', 'initialized', 'textDocument/didOpen']);
  await closeThroughPeer(client, peer);
  expect(peer.call('shutdown')).not.toHaveProperty('params');
  expect(peer.call('exit')).not.toHaveProperty('params');
  expect(peer.kill).not.toHaveBeenCalled();
});

it.each([
  [{ serverInfo: { version: '7.1.1' }, capabilities: { positionEncoding: 'utf-16' } }, /7\.1\.1; expected 7\.1\.1-rc/],
  [{ capabilities: { positionEncoding: 'utf-16' } }, /version.*7\.1\.1-rc/],
  [{ serverInfo: { version: PINNED_VERSION }, capabilities: { positionEncoding: 'utf-8' } }, /UTF-16/],
] as const)('reaps an incompatible initialize peer without allowing documents', async (result, message) => {
  const peer = new Peer(result);
  const start = startClient();
  await expect(start).rejects.toBeInstanceOf(LspProtocolError);
  await expect(start).rejects.toThrow(message);
  expect(peer.received.map((frame) => frame.method)).toEqual(['initialize']);
  expect(peer.kill).toHaveBeenCalledTimes(1);
});

it('correlates out-of-order replies across split UTF-8 and coalesced frames', async () => {
  const peer = new Peer();
  const client = await startClient();
  const left = client.request('textDocument/hover', {});
  const right = client.request('textDocument/documentSymbol', {});
  const result = 'résumé 🧭';
  const rightFrame = frame({ id: peer.call('textDocument/documentSymbol').id, result });
  const split = rightFrame.indexOf(Buffer.from('🧭')) + 1;
  peer.stdout.write(rightFrame.subarray(0, 3));
  peer.stdout.write(rightFrame.subarray(3, split));
  peer.stdout.write(Buffer.concat([
    rightFrame.subarray(split),
    frame({ method: 'window/logMessage', params: { message: 'diagnostic context' } }),
    frame({ method: 'textDocument/publishDiagnostics', params: { diagnostics: [] } }),
    frame({ id: peer.call('textDocument/hover').id, result: null }),
  ]));
  await expect(right).resolves.toBe(result);
  await expect(left).resolves.toBeNull();
  await closeThroughPeer(client, peer);
});

it('answers concurrent callbacks and declines writes using the original request ids', async () => {
  const peer = new Peer();
  const client = await startClient();
  const result = client.request('textDocument/documentSymbol', {});
  peer.send(
    { id: 'config-1', method: 'workspace/configuration', params: { items: [{ section: 'typescript' }, { section: 'editor' }] } },
    { id: 'registration', method: 'client/registerCapability', params: { registrations: [] } },
    { id: 42, method: 'workspace/applyEdit', params: { edit: { changes: {} } } },
    { id: 'other', method: 'workspace/unsupported' },
  );
  expect(peer.received.slice(-4)).toEqual([
    { jsonrpc: '2.0', id: 'config-1', result: [null, null] },
    { jsonrpc: '2.0', id: 'registration', result: null },
    { jsonrpc: '2.0', id: 42, result: { applied: false } },
    { jsonrpc: '2.0', id: 'other', error: { code: -32601, message: 'Method not found' } },
  ]);
  peer.reply(peer.call('textDocument/documentSymbol'), []);
  await expect(result).resolves.toEqual([]);
  await closeThroughPeer(client, peer);
});

it('keeps named JSON-RPC errors distinct and consumes late replies after timeout', async () => {
  vi.useFakeTimers();
  const peer = new Peer();
  const client = await startClient();
  const absent = client.request('unknownMethod');
  const absentCheck = expect(absent).rejects.toBeInstanceOf(LspMethodNotFoundError);
  peer.send({ id: peer.call('unknownMethod').id, error: { code: -32601, message: 'Method not found' } });
  await absentCheck;

  const refused = client.request('textDocument/hover');
  const refusedCheck = expect(refused).rejects.toBeInstanceOf(LspResponseError);
  peer.send({ id: peer.call('textDocument/hover').id, error: { code: -32602, message: 'Invalid params' } });
  await refusedCheck;

  const timeout = client.request('textDocument/references');
  const timeoutCheck = expect(timeout).rejects.toBeInstanceOf(LspTimeoutError);
  await vi.advanceTimersToNextTimerAsync();
  await timeoutCheck;
  const next = client.request('textDocument/documentSymbol', {});
  peer.reply(peer.call('textDocument/references'), ['old']);
  peer.reply(peer.call('textDocument/documentSymbol'), ['new']);
  await expect(next).resolves.toEqual(['new']);
  await closeThroughPeer(client, peer);
  expect(vi.getTimerCount()).toBe(0);
});

it('settles all in-flight requests when the owned child exits unexpectedly', async () => {
  const peer = new Peer();
  const client = await startClient();
  const a = expect(client.request('textDocument/hover')).rejects.toBeInstanceOf(LspTransportClosedError);
  const b = expect(client.request('textDocument/documentSymbol')).rejects.toBeInstanceOf(LspTransportClosedError);
  peer.finish(1, null);
  await Promise.all([a, b]);
  await expect(client.request('textDocument/references')).rejects.toBeInstanceOf(LspTransportClosedError);
  await client.close();
});

it.each(['before shutdown', 'during shutdown', 'after stdout ends'] as const)(
  'reports spontaneous native death %s after close has started',
  async (phase) => {
    const peer = new Peer();
    const client = await startClient();
    const read = client.request('textDocument/documentSymbol', {});
    peer.reply(peer.call('textDocument/documentSymbol'), []);
    await expect(read).resolves.toEqual([]);

    const reaped = once(peer, 'close');
    const close = client.close();
    expect(client.close()).toBe(close);
    const result = close.then(() => undefined, (error: unknown) => error);
    if (phase !== 'before shutdown') {
      await Promise.resolve();
      expect(peer.call('shutdown')).not.toHaveProperty('params');
    }
    if (phase === 'after stdout ends') {
      peer.stdout.once('end', () => peer.finish(2, null));
      peer.stdout.end();
    } else {
      peer.finish(2, null);
    }

    expect(await reaped).toEqual([2, null]);
    const error = await result;
    clients.delete(client);
    expect(error).toBeInstanceOf(LspTransportClosedError);
    expect(error).toHaveProperty('message', expect.stringContaining('code 2'));
    expect(errorCodeOf(error)).toBe('LspTransportClosed');
    expect(peer.received.some(({ method }) => method === 'exit')).toBe(false);
    expect(peer.kill).not.toHaveBeenCalled();
  },
);

it('closes once, drains pending requests and still sends exit when shutdown never replies', async () => {
  vi.useFakeTimers();
  const peer = new Peer();
  const client = await startClient();
  const pending = expect(client.request('textDocument/hover')).rejects.toBeInstanceOf(LspTransportClosedError);
  const close = client.close();
  expect(client.close()).toBe(close);
  await expect(client.request('textDocument/documentSymbol')).rejects.toBeInstanceOf(LspTransportClosedError);
  await pending;
  await vi.advanceTimersToNextTimerAsync();
  await close;
  expect(peer.received.slice(-2).map((message) => message.method)).toEqual(['shutdown', 'exit']);
  expect(peer.kill).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it('kills and reaps the owned child if its transport breaks before close', async () => {
  const peer = new Peer();
  const client = await startClient();
  const first = expect(client.request('textDocument/hover')).rejects.toBeInstanceOf(LspTransportClosedError);
  const second = expect(client.request('textDocument/definition')).rejects.toBeInstanceOf(LspTransportClosedError);
  peer.stdin.destroy(Object.assign(new Error('write pipe closed'), { code: 'EPIPE' }));
  await Promise.all([first, second]);
  await client.close();
  expect(peer.kill).toHaveBeenCalledExactlyOnceWith('SIGKILL');
});

it('forces and observes reap after an orderly exit request goes unanswered', async () => {
  vi.useFakeTimers();
  const peer = new Peer();
  peer.exitOnNotification = false;
  const client = await startClient();
  const reaped = once(peer, 'close');
  const close = client.close();
  await Promise.resolve();
  peer.reply(peer.call('shutdown'), null);
  await vi.advanceTimersToNextTimerAsync();
  await close;
  expect(await reaped).toEqual([null, 'SIGKILL']);
  expect(peer.call('exit')).not.toHaveProperty('params');
  expect(peer.kill).toHaveBeenCalledExactlyOnceWith('SIGKILL');
  expect(vi.getTimerCount()).toBe(0);
});

it('refuses compiler or platform packages without an exported manifest', () => {
  const noCompiler = makeTempRoot();
  writeManifest(noCompiler, 'typescript', { name: 'typescript', version: PINNED_VERSION, exports: {} });
  expect(() => resolveNativeTypeScript(noCompiler)).toThrow(/typescript.*package\.json/);
  const root = makeTempRoot();
  writeManifest(root, 'typescript', {
    name: 'typescript',
    version: PINNED_VERSION,
    optionalDependencies: { [platformName]: PINNED_VERSION },
  });
  writeManifest(root, platformName, { name: platformName, version: PINNED_VERSION, exports: {} });
  expect(() => resolveNativeTypeScript(root)).toThrow(platformName);
});

it.each(['7.0.2', '7.1.1'])('refuses TypeScript %s before looking for an executable', (version) => {
  const root = makeTempRoot();
  const workspace = join(root, 'workspace');
  mkdirSync(workspace);
  writeManifest(root, 'typescript', {
    name: 'typescript',
    version,
    optionalDependencies: { [platformName]: version },
  });
  const resolveWorkspace = () => resolveNativeTypeScript(workspace);
  expect(resolveWorkspace).toThrow(TsResolutionError);
  expect(resolveWorkspace).toThrow(`version ${version} is unverified for LSP; expected ${PINNED_VERSION}`);
});

it('uses normal workspace-local lookup for the matching platform package', () => {
  const root = makeTempRoot();
  const local = join(root, 'workspace');
  mkdirSync(local);
  writeManifest(root, 'typescript', { name: 'typescript', version: '7.0.3' });
  const selected = writeManifest(local, 'typescript', {
    name: 'typescript',
    version: PINNED_VERSION,
    optionalDependencies: { [platformName]: PINNED_VERSION },
  });
  const binary = writeManifest(selected, platformName, { name: platformName, version: PINNED_VERSION });
  const executable = join(binary, 'lib', compiledName);
  mkdirSync(dirname(executable));
  writeFileSync(executable, '');
  expect(pathKey(resolveNativeTypeScript(local).executable)).toBe(pathKey(executable));
  writeManifest(selected, platformName, { name: platformName, version: '7.1.1' });
  expect(() => resolveNativeTypeScript(local)).toThrow(`Expected ${platformName} version ${PINNED_VERSION}`);
  expect(() => resolveNativeTypeScript(root)).toThrow(/7\.0\.3/);
});

it('normalizes percent-encoded file paths and uses Windows drive identity where applicable', () => {
  const path = resolve('test/fixtures/flat/src/café index.ts');
  const url = pathToFileURL(path).href;
  const encodedDrive = url.replace(/^file:\/\/\/([A-Z]):/i, (_whole, drive: string) => `file:///${drive.toLowerCase()}%3A`);
  const normalized = normalizeLspFileUri(encodedDrive);
  expect(normalized.key).toBe(pathKey(path));
  expect(pathKey(normalized.path)).toBe(pathKey(path));
  expect(() => normalizeLspFileUri('https://example.invalid/index.ts')).toThrow(LspProtocolError);
});

async function checkNativeSession(root: string, fixture: string, source: string, text: string, iteration: number): Promise<void> {
  const uri = pathToFileURL(source).href;
  const before = snapshot(fixture);
  const expectedExe = realpathSync(join(nativeModules, platformName, 'lib', compiledName));
  expect(pathKey(realpathSync(resolveNativeTypeScript(fixture).executable))).toBe(pathKey(expectedExe));

  const native = await vi.importActual<typeof import('../src/lsp/native-tsc.js')>('../src/lsp/native-tsc.js');
  let stopped: Promise<unknown[]> | undefined;
  let sawOptOut = false;
  let sawRegistration = false;
  let diagnostic = '';
  vi.mocked(spawnNativeTypeScript).mockImplementationOnce((dir) => {
    const spawned = native.spawnNativeTypeScript(dir);
    const owner = { reaped: false };
    tempRoots.set(root, owner);
    stopped = new Promise((done) => {
      spawned.child.once('close', (code, signal) => {
        owner.reaped = true;
        done([code, signal]);
      });
    });
    spawned.child.stderr.on('data', (chunk: Buffer) => {
      if (diagnostic.length < 2048) diagnostic += chunk.toString().slice(0, 2048 - diagnostic.length);
    });
    watchFrames(spawned.child.stdout, ({ method, params }) => {
      if (method === 'client/registerCapability') sawRegistration = true;
      if (method === 'window/logMessage') {
        const log = (params as { message?: string } | undefined)?.message ?? '';
        sawOptOut ||= log.includes('received formatting options from initialization') &&
          log.includes('automaticTypeAcquisition:map[enabled:false]');
      }
    });
    return spawned;
  });

  try {
    const client = await startClient(fixture);
    expect(client.version).toBe(PINNED_VERSION);
    expect(client.positionEncoding).toBe('utf-16');
    client.notify('textDocument/didOpen', { textDocument: { uri, languageId: 'typescript', version: 1, text } });
    const symbols = await client.request<Array<{ name: string }>>('textDocument/documentSymbol', { textDocument: { uri } });
    expect(symbols.map(({ name }) => name)).toEqual(['landmark', 'right']);
    const references = await client.request<Array<{ uri: string }>>('textDocument/references', {
      textDocument: { uri },
      position: { line: 0, character: text.indexOf('landmark') },
      context: { includeDeclaration: true },
    });
    expect(references.map((entry) => normalizeLspFileUri(entry.uri).key)).toEqual([pathKey(source), pathKey(source)]);
    expect(sawOptOut).toBe(true);
    expect(sawRegistration).toBe(true);
    await client.close();
    await expect(stopped).resolves.toEqual([1, null]);
    clients.delete(client);
    expect(snapshot(fixture)).toEqual(before);
  } catch (cause) {
    const detail = diagnostic ? `\n${diagnostic}` : '';
    throw new Error(`Native LSP session ${iteration} failed${detail}`, { cause });
  }
}

it('reaps pinned native sessions after real reads and leaves fixture bytes intact', async () => {
  const root = makeTempRoot();
  const fixture = join(root, 'work space');
  cpSync(fixtures, fixture, { recursive: true });
  const source = join(fixture, 'src', 'café index.ts');
  const text = '/* 🧭 */ export const landmark = 1;\nexport const right = landmark;\n';
  writeFileSync(source, text);
  symlinkSync(nativeModules, join(root, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  for (let iteration = 1; iteration <= 32; iteration++) {
    await checkNativeSession(root, fixture, source, text, iteration);
  }
}, 120_000);

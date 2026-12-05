import { basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pathKey } from '../core/paths.js';
import { spawnNativeTypeScript, type NativeTsProcess } from './native-tsc.js';

const MAX_HEADER_BYTES = 8 * 1024;
const MAX_BODY_BYTES = 16 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 10_000;
const SHUTDOWN_TIMEOUT_MS = 2_000;
const EXIT_TIMEOUT_MS = 2_000;
const REAP_TIMEOUT_MS = 2_000;
const METHOD_NOT_FOUND = -32601;

export class LspProtocolError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'LspProtocolError';
  }
}

export class LspResponseError extends Error {
  constructor(method: string, readonly responseCode: number, message: string) {
    super(`LSP ${method} failed (${responseCode}): ${message}`);
    this.name = 'LspResponseError';
  }
}

export class LspMethodNotFoundError extends LspResponseError {
  constructor(method: string, message: string) {
    super(method, METHOD_NOT_FOUND, message);
    this.name = 'LspMethodNotFoundError';
  }
}

export class LspTimeoutError extends Error {
  constructor(method: string) {
    super(`Timed out waiting for LSP ${method}`);
    this.name = 'LspTimeoutError';
  }
}

export class LspTransportClosedError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'LspTransportClosedError';
  }
}

export class UnsupportedOnBackendError extends Error {
  constructor(tool: string, version: string, owningRow: string) {
    super(`${tool} is unsupported on the TypeScript ${version} backend; see ${owningRow}`);
    this.name = 'UnsupportedOnBackendError';
  }
}

/** Decode with the host's file-URI rules before comparing identity. */
export function normalizeLspFileUri(uri: string): { path: string; key: string } {
  try {
    const path = fileURLToPath(uri);
    return { path, key: pathKey(path) };
  } catch (cause) {
    throw new LspProtocolError('Expected an LSP file URI valid on this host', { cause });
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function contentLength(header: Buffer): number {
  const text = header.toString('latin1');
  if (/[^\t\r\n\x20-\x7e]/.test(text)) throw new LspProtocolError('Expected an ASCII LSP header');
  let length: number | undefined;
  for (const line of text.split('\r\n')) {
    const field = /^([a-z][a-z0-9-]*):[\t ]*(.*)$/i.exec(line);
    if (!field) throw new LspProtocolError('Invalid LSP header field');
    if (field[1]!.toLowerCase() !== 'content-length') continue;
    if (length !== undefined || !/^\d+$/.test(field[2]!.trim())) {
      throw new LspProtocolError('Expected one numeric LSP Content-Length');
    }
    length = Number(field[2]);
  }
  if (length === undefined || length < 1 || length > MAX_BODY_BYTES) {
    throw new LspProtocolError(`LSP Content-Length must be between 1 and ${MAX_BODY_BYTES} bytes`);
  }
  return length;
}

class FrameReader {
  readonly #header = Buffer.allocUnsafe(MAX_HEADER_BYTES);
  readonly #decoder = new TextDecoder('utf-8', { fatal: true });
  #headerBytes = 0;
  #bodyBytes = 0;
  #body: Buffer | undefined;

  push(chunk: Buffer, receive: (value: unknown) => void): void {
    let offset = 0;
    while (offset < chunk.length) {
      if (!this.#body) {
        if (this.#headerBytes === this.#header.length) throw new LspProtocolError('LSP header exceeded its byte limit');
        this.#header[this.#headerBytes++] = chunk[offset++]!;
        const end = this.#headerBytes;
        if (end >= 4 && this.#header.readUInt32BE(end - 4) === 0x0d0a0d0a) {
          this.#body = Buffer.allocUnsafe(contentLength(this.#header.subarray(0, end - 4)));
          this.#headerBytes = 0;
        }
        continue;
      }

      const bytes = Math.min(chunk.length - offset, this.#body.length - this.#bodyBytes);
      chunk.copy(this.#body, this.#bodyBytes, offset, offset + bytes);
      offset += bytes;
      this.#bodyBytes += bytes;
      if (this.#bodyBytes === this.#body.length) {
        const complete = this.#body;
        this.#body = undefined;
        this.#bodyBytes = 0;
        receive(this.#parse(complete));
      }
    }
  }

  #parse(body: Buffer): unknown {
    try {
      return JSON.parse(this.#decoder.decode(body)) as unknown;
    } catch (cause) {
      throw new LspProtocolError('Invalid UTF-8 JSON in LSP message', { cause });
    }
  }
}

interface PendingRequest {
  method: string;
  timer: ReturnType<typeof setTimeout>;
  resolve: (result: unknown) => void;
  reject: (error: unknown) => void;
}

type ExitPhase = 'beforeExit' | 'orderly' | 'forced';

interface CloseStatus {
  code: number | null;
  signal: NodeJS.Signals | null;
  phase: ExitPhase;
}

function describeExit({ code, signal }: CloseStatus): string {
  return signal ?? `code ${code ?? 'unknown'}`;
}

export class LspClient {
  readonly positionEncoding = 'utf-16';
  readonly #child: NativeTsProcess['child'];
  readonly #pending = new Map<number, PendingRequest>();
  readonly #childClosed: Promise<CloseStatus>;
  #reader: FrameReader | undefined = new FrameReader();
  #nextId = 0;
  #version: string | undefined;
  #processExit: CloseStatus | undefined;
  #status: CloseStatus | undefined;
  #failure: LspProtocolError | LspTransportClosedError | undefined;
  #closing: Promise<void> | undefined;
  #exitPhase: ExitPhase = 'beforeExit';

  private constructor(child: NativeTsProcess['child']) {
    this.#child = child;
    this.#childClosed = new Promise((resolve) => {
      child.once('close', (code, signal) => {
        this.#status = this.#recordExit(code, signal);
        resolve(this.#status);
      });
    });
    child.once('exit', (code, signal) => {
      this.#recordExit(code, signal);
    });
    child.on('error', (cause) => this.#fail(new LspTransportClosedError('Native TypeScript process failed', { cause })));
    child.stdin.on('error', (cause) => this.#fail(new LspTransportClosedError('Native TypeScript input failed', { cause })));
    child.stdout.on('error', (cause) => this.#fail(new LspTransportClosedError('Native TypeScript output failed', { cause })));
    child.stderr.on('error', (cause) => this.#fail(new LspTransportClosedError('Native TypeScript error stream failed', { cause })));
    child.stdout.on('end', () => {
      if (this.#exitPhase === 'beforeExit') this.#fail(new LspTransportClosedError('Native TypeScript output ended'));
    });
    child.stdout.on('data', (chunk: Buffer) => {
      try {
        this.#reader?.push(chunk, (message) => this.#receive(message));
      } catch (error) {
        if (error instanceof LspTransportClosedError || error instanceof LspProtocolError) {
          this.#fail(error);
        } else {
          this.#fail(new LspProtocolError('Could not process an LSP message', { cause: error }));
        }
      }
    });
    child.stderr.resume();
  }

  static async start(tsconfigDir: string): Promise<LspClient> {
    const { child, version } = spawnNativeTypeScript(tsconfigDir);
    const client = new LspClient(child);
    try {
      const rootUri = pathToFileURL(tsconfigDir).href;
      const result = await client.#request('initialize', {
        processId: process.pid,
        rootUri,
        workspaceFolders: [{ uri: rootUri, name: basename(tsconfigDir) || tsconfigDir }],
        capabilities: { general: { positionEncodings: [client.positionEncoding] } },
        // Do not advertise workspace.configuration. The pinned server applies these
        // preferences before handling documents, without requesting dynamic configuration.
        initializationOptions: {
          runExternalCode: false,
          userPreferences: { tsserver: { automaticTypeAcquisition: { enabled: false } } },
        },
      }, REQUEST_TIMEOUT_MS);
      client.#initialize(result, version);
      return client;
    } catch (error) {
      try {
        await client.close();
      } catch (reapError) {
        // Keep the startup classification while preserving the separate reap failure.
        if (error instanceof Error) {
          throw Object.assign(error, { cause: new AggregateError([error.cause, reapError], 'LSP startup cleanup failed') });
        }
        throw reapError;
      }
      throw error;
    }
  }

  get version(): string {
    if (this.#version === undefined) throw new LspProtocolError('Native TypeScript has not initialized');
    return this.#version;
  }

  request<TResult = unknown>(method: string, params?: unknown): Promise<TResult> {
    if (this.#closing) return Promise.reject(new LspTransportClosedError('Native TypeScript LSP client is closing'));
    return this.#request(method, params, REQUEST_TIMEOUT_MS) as Promise<TResult>;
  }

  notify(method: string, params?: unknown): void {
    if (this.#closing) throw new LspTransportClosedError('Native TypeScript LSP client is closing');
    this.#write({ method, params });
  }

  close(): Promise<void> {
    if (!this.#closing) {
      // An already-failed connection only needs cleanup. Once graceful close
      // starts, a later process failure is part of this close's result.
      const graceful = this.#version !== undefined && !this.#failure && !this.#processExit;
      this.#closing = Promise.resolve().then(() => this.#finishClose(graceful));
    }
    return this.#closing;
  }

  #recordExit(code: number | null, signal: NodeJS.Signals | null): CloseStatus {
    if (!this.#processExit) {
      this.#processExit = { code, signal, phase: this.#exitPhase };
      if (this.#exitPhase === 'beforeExit') {
        this.#fail(new LspTransportClosedError(
          `Native TypeScript exited before LSP exit (${describeExit(this.#processExit)})`,
        ));
      }
    }
    return this.#processExit;
  }

  #initialize(result: unknown, version: string): void {
    const capabilities = isRecord(result) ? result.capabilities : undefined;
    if (!isRecord(capabilities)) throw new LspProtocolError('LSP initialize did not return capabilities');
    const encoding = capabilities.positionEncoding;
    if (encoding !== undefined && encoding !== this.positionEncoding) {
      throw new LspProtocolError('Native TypeScript did not negotiate UTF-16');
    }
    const info = isRecord(result) ? result.serverInfo : undefined;
    const reported = isRecord(info) ? info.version : undefined;
    if (reported !== version) {
      throw new LspProtocolError(
        `Native TypeScript reported version ${typeof reported === 'string' ? reported : '(missing)'}; expected ${version}`,
      );
    }
    this.#write({ method: 'initialized', params: {} });
    if (this.#failure) throw this.#failure;
    this.#version = reported;
  }

  #request(method: string, params: unknown, timeoutMs: number): Promise<unknown> {
    if (this.#failure) return Promise.reject(this.#failure);
    const id = ++this.#nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.#takePending(id)?.reject(new LspTimeoutError(method)), timeoutMs);
      this.#pending.set(id, { method, timer, resolve, reject });
      try {
        this.#write({ id, method, params });
      } catch (error) {
        this.#takePending(id)?.reject(error);
      }
    });
  }

  #takePending(id: number): PendingRequest | undefined {
    const pending = this.#pending.get(id);
    if (pending) {
      clearTimeout(pending.timer);
      this.#pending.delete(id);
    }
    return pending;
  }

  #fail(error: LspProtocolError | LspTransportClosedError): void {
    this.#failure ??= error;
    this.#reader = undefined;
    this.#rejectPending(this.#failure);
  }

  #rejectPending(error: Error): void {
    for (const id of this.#pending.keys()) this.#takePending(id)?.reject(error);
  }

  #write(message: Record<string, unknown>): void {
    if (this.#failure) throw this.#failure;
    let body: Buffer;
    try {
      body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...message }));
    } catch (cause) {
      throw new LspProtocolError('Could not encode an LSP message', { cause });
    }
    if (body.length > MAX_BODY_BYTES) throw new LspProtocolError('Outgoing LSP message exceeded its byte limit');
    const header = Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, 'ascii');
    if (!this.#child.stdin.writable) {
      const failure = new LspTransportClosedError('Native TypeScript input is closed');
      this.#fail(failure);
      throw failure;
    }
    try {
      this.#child.stdin.write(Buffer.concat([header, body]));
    } catch (cause) {
      const failure = new LspTransportClosedError('Could not write to native TypeScript', { cause });
      this.#fail(failure);
      throw failure;
    }
  }

  #receive(message: unknown): void {
    if (!isRecord(message) || message.jsonrpc !== '2.0') throw new LspProtocolError('Invalid LSP JSON-RPC message');
    const id = message.id;
    if (Object.hasOwn(message, 'method')) {
      if (typeof message.method !== 'string') throw new LspProtocolError('Expected an LSP method name');
      // Consume pushed notifications, including logs and diagnostics, without retaining them.
      if (!Object.hasOwn(message, 'id')) return;
      if (typeof id !== 'string' && !(typeof id === 'number' && Number.isInteger(id))) {
        throw new LspProtocolError('Expected a string or integer LSP request id');
      }
      this.#reply(id, message.method, message.params);
      return;
    }

    // Client-generated ids are numeric; never let a callback's string id satisfy them.
    if (typeof id !== 'number') return;
    const pending = this.#pending.get(id);
    if (!pending) return;
    const hasResult = Object.hasOwn(message, 'result');
    const hasError = Object.hasOwn(message, 'error');
    if (hasResult === hasError) throw new LspProtocolError('Expected exactly one LSP reply result or error');
    if (hasResult) {
      this.#takePending(id)?.resolve(message.result);
      return;
    }
    const error = message.error;
    if (!isRecord(error) || typeof error.code !== 'number' || !Number.isInteger(error.code) || typeof error.message !== 'string') {
      throw new LspProtocolError('Invalid LSP reply error');
    }
    const failure = error.code === METHOD_NOT_FOUND
      ? new LspMethodNotFoundError(pending.method, error.message)
      : new LspResponseError(pending.method, error.code, error.message);
    this.#takePending(id)?.reject(failure);
  }

  #reply(id: number | string, method: string, params: unknown): void {
    switch (method) {
      case 'workspace/configuration': {
        const items = isRecord(params) && Array.isArray(params.items) ? params.items : [];
        this.#write({ id, result: items.map(() => null) });
        break;
      }
      case 'client/registerCapability':
        this.#write({ id, result: null });
        break;
      case 'workspace/applyEdit':
        this.#write({ id, result: { applied: false } });
        break;
      default:
        this.#write({ id, error: { code: METHOD_NOT_FOUND, message: 'Method not found' } });
    }
  }

  async #waitForClose(timeoutMs: number): Promise<CloseStatus | undefined> {
    if (this.#status) return this.#status;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), timeoutMs);
    });
    try {
      return await Promise.race([this.#childClosed, deadline]);
    } finally {
      clearTimeout(timer);
    }
  }

  async #finishClose(graceful: boolean): Promise<void> {
    this.#rejectPending(new LspTransportClosedError('Native TypeScript LSP client is closing'));
    if (graceful && !this.#failure) {
      try {
        await this.#request('shutdown', undefined, SHUTDOWN_TIMEOUT_MS);
      } catch {
        // Shutdown refusal or timeout still permits exit while the transport is writable.
      }
      if (!this.#failure) {
        this.#exitPhase = 'orderly';
        try {
          this.#write({ method: 'exit' });
        } catch {
          this.#exitPhase = 'beforeExit';
          // A failed exit write leaves forceful termination as the remaining option.
        }
      }
    }

    const stopped = this.#status ?? (graceful ? await this.#waitForClose(EXIT_TIMEOUT_MS) : undefined);
    const outcome = stopped ?? await this.#forceReap();
    if (!graceful) return;
    if (outcome.phase === 'forced' && outcome.signal === 'SIGKILL') return;
    if (outcome.phase === 'orderly' && outcome.signal === null && (outcome.code === 0 || outcome.code === 1)) return;
    const failure = outcome.phase === 'beforeExit' ? 'exited before LSP exit' : 'failed to exit cleanly';
    throw new LspTransportClosedError(`Native TypeScript ${failure} (${describeExit(outcome)})`);
  }

  async #forceReap(): Promise<CloseStatus> {
    let killError: unknown;
    if (!this.#processExit) {
      const previousPhase = this.#exitPhase;
      this.#exitPhase = 'forced';
      try {
        if (!this.#child.kill('SIGKILL')) this.#exitPhase = previousPhase;
      } catch (error) {
        this.#exitPhase = previousPhase;
        killError = error;
      }
    }
    const stopped = await this.#waitForClose(REAP_TIMEOUT_MS);
    if (!stopped) {
      throw new LspTransportClosedError('Native TypeScript child did not close after termination', { cause: killError });
    }
    return stopped;
  }
}

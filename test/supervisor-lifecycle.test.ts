import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Supervisor bookkeeping under hostile event orderings (late stderr chunks, a child that emits
// 'error' but never 'exit', a synchronous send failure). Real workers cannot be made to do these on
// demand, so `fork` is replaced by a controllable fake; everything else is the real Supervisor.
class FakeChild extends EventEmitter {
  stderr = new PassThrough();
  sendThrows: Error | undefined;
  killed = false;
  send(msg: { id: number; kind: string }, cb?: (err: Error | null) => void): boolean {
    if (this.sendThrows) throw this.sendThrows;
    if (msg.kind === 'init') setImmediate(() => this.emit('message', { id: msg.id, result: { version: '5.9.3' } }));
    cb?.(null);
    return true;
  }
  kill(): boolean {
    this.killed = true;
    return true;
  }
}

const children: FakeChild[] = [];
vi.mock('node:child_process', () => ({
  fork: vi.fn(() => {
    const c = new FakeChild();
    children.push(c);
    return c;
  }),
}));

import { fork } from 'node:child_process';
import { errorCodeOf } from '../src/core/error-codes.js';
import { runCancelable } from '../src/host/request-cancellation.js';
import {
  DEFAULT_WORKER_MAX_OLD_SPACE_MB,
  InvalidWorkerHeapLimitError,
  Supervisor,
  WORKER_MAX_OLD_SPACE_ENV,
  WorkerCrashError,
  parseWorkerMaxOldSpaceMb,
} from '../src/host/supervisor.js';

let sup: Supervisor;
beforeEach(() => {
  children.length = 0;
  sup = new Supervisor();
});
afterEach(() => sup.killAll());

const chunk = (s: string) => Buffer.from(s, 'utf8');

describe('request cancellation', () => {
  it.each(['cancel', 'close', 'failed send'])('keeps pending work until the child settles it (%s)', async (mode) => {
    await sup.spawn('ws_1', 'C:/x/tsconfig.json');
    const child = children[0]!;
    const send = vi.spyOn(child, 'send');
    const source = new AbortController();
    const pending = runCancelable('hang', source.signal, () => mode === 'close', () => sup.request('ws_1', { kind: 'hang' }));
    const { id } = send.mock.calls[0]![0];
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      if (mode === 'failed send') child.sendThrows = new Error('closed');
      source.abort();
      await Promise.resolve();
      expect(send.mock.calls.map(([msg]) => msg)).toEqual([
        { kind: 'hang', id }, ...(mode === 'close' ? [] : [{ kind: 'cancel', id }]),
      ]);
      expect(log).toHaveBeenCalledTimes(mode === 'failed send' ? 1 : 0);
      expect(sup.pendingCount('ws_1')).toBe(1);
      child.emit('message', { id, result: 42 });
      await expect(pending).resolves.toBe(42);
      expect(sup.pendingCount('ws_1')).toBe(0);
    } finally {
      log.mockRestore();
    }
  });
});

describe('Supervisor: per-child stderr (M4)', () => {
  const splitCases = ['é', '€', '😀'].flatMap((text) => {
    const bytes = chunk(text);
    return Array.from({ length: bytes.length - 1 }, (_, index) => ({
      text, chunks: [bytes.subarray(0, index + 1), bytes.subarray(index + 1)],
    }));
  });
  splitCases.push({ text: '😀', chunks: [...chunk('😀')].map((byte) => Buffer.from([byte])) });

  it.each(splitCases)('preserves $text across stderr chunks $chunks', async ({ text, chunks }) => {
    await sup.spawn('ws_1', 'C:/x/tsconfig.json');
    const c = children[0]!;
    c.stderr.write(chunk('before:'));
    for (const bytes of chunks) c.stderr.write(bytes);
    c.stderr.write(chunk(':after'));
    const pending = sup.request('ws_1', { kind: 'hang' });
    c.emit('exit', 3);
    const err = (await pending.catch((e: unknown) => e)) as WorkerCrashError;
    expect(err).toBeInstanceOf(WorkerCrashError);
    expect(err.stderrTail).toBe('before:' + text + ':after');
  });

  it("a respawned worker's crash tail holds only its own stderr, even if the killed one writes late", async () => {
    await sup.spawn('ws_1', 'C:/x/tsconfig.json');
    const [a] = children;
    a!.stderr.write(chunk('OLD-WORKER-NOISE'));
    const oldBytes = chunk('€');
    a!.stderr.write(oldBytes.subarray(0, 1));
    sup.kill('ws_1');
    await sup.spawn('ws_1', 'C:/x/tsconfig.json');
    const b = children[1]!;
    b.stderr.write(chunk('NEW-WORKER-STDERR-é'));
    a!.stderr.write(oldBytes.subarray(1));
    a!.stderr.write(chunk('LATE-CHUNK-FROM-KILLED-WORKER')); // arrives after the kill and the respawn
    a!.emit('exit', 0); // the killed child's exit must not disturb the new registration either
    expect(sup.has('ws_1')).toBe(true);

    const pending = sup.request('ws_1', { kind: 'hang' });
    b.emit('exit', 9);
    const err = (await pending.catch((e: unknown) => e)) as WorkerCrashError;
    expect(err).toBeInstanceOf(WorkerCrashError);
    expect(err.exitCode).toBe(9);
    expect(err.stderrTail).toBe('NEW-WORKER-STDERR-é');
  });

  it('a stderr chunk after exit or kill does not resurrect any state', async () => {
    await sup.spawn('ws_1', 'C:/x/tsconfig.json');
    const a = children[0]!;
    a.emit('exit', 1);
    expect(sup.has('ws_1')).toBe(false);
    a.stderr.write(chunk('after exit'));
    expect(sup.has('ws_1')).toBe(false);
    await sup.spawn('ws_1', 'C:/x/tsconfig.json');
    const pending = sup.request('ws_1', { kind: 'hang' });
    children[1]!.emit('exit', 2);
    const err = (await pending.catch((e: unknown) => e)) as WorkerCrashError;
    expect(err.stderrTail).toBe('');
  });

  it('keeps only the last 2 KiB of a chatty worker', async () => {
    await sup.spawn('ws_1', 'C:/x/tsconfig.json');
    const c = children[0]!;
    c.stderr.write(chunk('a'.repeat(5000)));
    c.stderr.write(chunk('END'));
    const pending = sup.request('ws_1', { kind: 'hang' });
    c.emit('exit', 3);
    const err = (await pending.catch((e: unknown) => e)) as WorkerCrashError;
    expect(err.stderrTail.length).toBe(2048);
    expect(err.stderrTail.endsWith('END')).toBe(true);
  });

  it('never starts the tail with half a surrogate pair', async () => {
    await sup.spawn('ws_1', 'C:/x/tsconfig.json');
    const c = children[0]!;
    c.stderr.write(chunk('x\u{1F600}' + 'b'.repeat(2047)));
    const pending = sup.request('ws_1', { kind: 'hang' });
    c.emit('exit', 3);
    const err = (await pending.catch((e: unknown) => e)) as WorkerCrashError;
    expect(err.stderrTail).toBe('b'.repeat(2047));
  });
});

describe('Supervisor: request bookkeeping (M5)', () => {
  it('a synchronous child.send throw rejects the request AND removes its pending entry', async () => {
    await sup.spawn('ws_1', 'C:/x/tsconfig.json');
    children[0]!.sendThrows = new Error('channel closed');
    const err = await sup.request('ws_1', { kind: 'ping' }).catch((e: unknown) => e);
    expect(err).toMatchObject({ name: 'WorkerNotRunningError', message: '[ws_1] could not reach worker: channel closed' });
    expect(errorCodeOf(err)).toBe('WorkerNotRunning');
    expect(sup.pendingCount('ws_1')).toBe(0);
  });

  it("a child 'error' with no 'exit' unregisters the worker and rejects what was in flight", async () => {
    await sup.spawn('ws_1', 'C:/x/tsconfig.json');
    const pending = sup.request('ws_1', { kind: 'hang' });
    expect(sup.pendingCount('ws_1')).toBe(1);
    children[0]!.emit('error', new Error('IPC broke'));
    const broke = await pending.catch((e: unknown) => e);
    expect(broke).toMatchObject({ name: 'WorkerNotRunningError', message: '[ws_1] worker error: IPC broke' });
    expect(errorCodeOf(broke)).toBe('WorkerNotRunning');
    expect(sup.has('ws_1')).toBe(false);
    expect(children[0]!.killed).toBe(true);
    const after = await sup.request('ws_1', { kind: 'ping' }).catch((e: unknown) => e);
    expect(after).toMatchObject({ name: 'WorkerNotRunningError', message: 'Workspace ws_1 is not loaded.' });
    expect(errorCodeOf(after)).toBe('WorkerNotRunning');
  });

  it("an 'error' from a stale (already replaced) child does not unregister the new worker", async () => {
    await sup.spawn('ws_1', 'C:/x/tsconfig.json');
    const a = children[0]!;
    sup.kill('ws_1');
    await sup.spawn('ws_1', 'C:/x/tsconfig.json');
    a.emit('error', new Error('late'));
    expect(sup.has('ws_1')).toBe(true);
  });
});

describe('Supervisor: per-worker heap limit', () => {
  const forkMock = vi.mocked(fork);
  let savedEnv: string | undefined;
  beforeEach(() => {
    savedEnv = process.env[WORKER_MAX_OLD_SPACE_ENV];
    forkMock.mockClear();
  });
  afterEach(() => {
    if (savedEnv === undefined) delete process.env[WORKER_MAX_OLD_SPACE_ENV];
    else process.env[WORKER_MAX_OLD_SPACE_ENV] = savedEnv;
  });

  const lastExecArgv = (): string[] => {
    const opts = forkMock.mock.calls.at(-1)?.[2] as { execArgv?: string[] } | undefined;
    return opts?.execArgv ?? [];
  };
  const heapFlags = (argv: string[]) => argv.filter((a) => a.startsWith('--max-old-space-size'));

  it('forks with the default --max-old-space-size when the env var is unset or empty', async () => {
    delete process.env[WORKER_MAX_OLD_SPACE_ENV];
    await sup.spawn('ws_1', 'C:/x/tsconfig.json');
    expect(heapFlags(lastExecArgv())).toEqual([`--max-old-space-size=${DEFAULT_WORKER_MAX_OLD_SPACE_MB}`]);

    process.env[WORKER_MAX_OLD_SPACE_ENV] = '';
    await sup.spawn('ws_2', 'C:/x/tsconfig.json');
    expect(heapFlags(lastExecArgv())).toEqual([`--max-old-space-size=${DEFAULT_WORKER_MAX_OLD_SPACE_MB}`]);
  });

  it('forks with the configured limit, keeping inherited flags but replacing an inherited heap limit', async () => {
    process.env[WORKER_MAX_OLD_SPACE_ENV] = '1536';
    const saved = process.execArgv;
    Object.defineProperty(process, 'execArgv', { value: ['--import=tsx', '--max-old-space-size=99'], configurable: true, writable: true });
    try {
      await sup.spawn('ws_1', 'C:/x/tsconfig.json');
    } finally {
      Object.defineProperty(process, 'execArgv', { value: saved, configurable: true, writable: true });
    }
    expect(lastExecArgv()).toEqual(['--import=tsx', '--max-old-space-size=1536']);
  });

  it.each(['0', '-1', '12.5', 'abc', '0x100', ' 512', '99999999999999999999'])('refuses %j at spawn without forking', async (raw) => {
    process.env[WORKER_MAX_OLD_SPACE_ENV] = raw;
    const err = await sup.spawn('ws_1', 'C:/x/tsconfig.json').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(InvalidWorkerHeapLimitError);
    expect((err as Error).name).toBe('InvalidWorkerHeapLimitError');
    expect((err as Error).message).toContain(WORKER_MAX_OLD_SPACE_ENV);
    expect(forkMock).not.toHaveBeenCalled();
    expect(sup.has('ws_1')).toBe(false);
  });

  it('parses the knob', () => {
    expect(parseWorkerMaxOldSpaceMb(undefined)).toBe(DEFAULT_WORKER_MAX_OLD_SPACE_MB);
    expect(parseWorkerMaxOldSpaceMb('2048')).toBe(2048);
    expect(() => parseWorkerMaxOldSpaceMb('2048MB')).toThrow(InvalidWorkerHeapLimitError);
  });
});

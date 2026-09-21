import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Supervisor bookkeeping under hostile event orderings (late stderr chunks, a child that emits
// 'error' but never 'exit', a synchronous send failure). Real workers cannot be made to do these on
// demand, so `fork` is replaced by a controllable fake; everything else is the real Supervisor.
class FakeChild extends EventEmitter {
  stderr = new EventEmitter();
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

import { Supervisor, WorkerCrashError } from '../src/host/supervisor.js';

let sup: Supervisor;
beforeEach(() => {
  children.length = 0;
  sup = new Supervisor();
});
afterEach(() => sup.killAll());

const chunk = (s: string) => Buffer.from(s, 'utf8');

describe('Supervisor: per-child stderr (M4)', () => {
  it("a respawned worker's crash tail holds only its own stderr, even if the killed one writes late", async () => {
    await sup.spawn('ws_1', 'C:/x/tsconfig.json');
    const [a] = children;
    a!.stderr.emit('data', chunk('OLD-WORKER-NOISE'));
    sup.kill('ws_1');
    await sup.spawn('ws_1', 'C:/x/tsconfig.json');
    const b = children[1]!;
    b.stderr.emit('data', chunk('NEW-WORKER-STDERR'));
    a!.stderr.emit('data', chunk('LATE-CHUNK-FROM-KILLED-WORKER')); // arrives after the kill and the respawn
    a!.emit('exit', 0); // the killed child's exit must not disturb the new registration either
    expect(sup.has('ws_1')).toBe(true);

    const pending = sup.request('ws_1', { kind: 'hang' });
    b.emit('exit', 9);
    const err = (await pending.catch((e: unknown) => e)) as WorkerCrashError;
    expect(err).toBeInstanceOf(WorkerCrashError);
    expect(err.exitCode).toBe(9);
    expect(err.stderrTail).toBe('NEW-WORKER-STDERR');
  });

  it('a stderr chunk after exit or kill does not resurrect any state', async () => {
    await sup.spawn('ws_1', 'C:/x/tsconfig.json');
    const a = children[0]!;
    a.emit('exit', 1);
    expect(sup.has('ws_1')).toBe(false);
    a.stderr.emit('data', chunk('after exit'));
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
    c.stderr.emit('data', chunk('a'.repeat(5000)));
    c.stderr.emit('data', chunk('END'));
    const pending = sup.request('ws_1', { kind: 'hang' });
    c.emit('exit', 3);
    const err = (await pending.catch((e: unknown) => e)) as WorkerCrashError;
    expect(err.stderrTail.length).toBe(2048);
    expect(err.stderrTail.endsWith('END')).toBe(true);
  });
});

describe('Supervisor: request bookkeeping (M5)', () => {
  it('a synchronous child.send throw rejects the request AND removes its pending entry', async () => {
    await sup.spawn('ws_1', 'C:/x/tsconfig.json');
    children[0]!.sendThrows = new Error('channel closed');
    await expect(sup.request('ws_1', { kind: 'ping' })).rejects.toThrowError(/channel closed/);
    expect(sup.pendingCount('ws_1')).toBe(0);
  });

  it("a child 'error' with no 'exit' unregisters the worker and rejects what was in flight", async () => {
    await sup.spawn('ws_1', 'C:/x/tsconfig.json');
    const pending = sup.request('ws_1', { kind: 'hang' });
    expect(sup.pendingCount('ws_1')).toBe(1);
    children[0]!.emit('error', new Error('IPC broke'));
    await expect(pending).rejects.toThrowError(/worker error: IPC broke/);
    expect(sup.has('ws_1')).toBe(false);
    expect(children[0]!.killed).toBe(true);
    await expect(sup.request('ws_1', { kind: 'ping' })).rejects.toThrowError(/not loaded/);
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

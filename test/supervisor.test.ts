import { afterEach, describe, expect, it, vi } from 'vitest';
import { fork } from 'node:child_process';
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { Supervisor, WorkerCrashError, WorkerRemoteError } from '../src/host/supervisor.js';
import { createRefusedWorkspace, REFUSED_TS_VERSION } from './helpers/refused-workspace.js';

const flat = resolve('test/fixtures/flat/tsconfig.json');
let sup: Supervisor;
afterEach(() => {
  sup?.killAll();
  vi.unstubAllEnvs();
});

describe('Supervisor', () => {
  it('spawns a worker and answers a ping', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    await expect(sup.request('ws_1', { kind: 'ping' })).resolves.toEqual({ ok: true });
  });

  it('reports the TS version the worker actually loaded (the fixture-local one, not the repo-root TS 7)', async () => {
    sup = new Supervisor();
    const init = await sup.spawn('ws_1', flat);
    const r = (await sup.request('ws_1', { kind: 'info' })) as { version: string };
    expect(r.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(r.version).toBe(init.version);
    expect(r.version.startsWith('7.')).toBe(false);
  });

  it('surfaces a compiler throw as an attributable error without killing the worker', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    await expect(sup.request('ws_1', { kind: 'boom' })).rejects.toThrowError(/ws_1/);
    await expect(sup.request('ws_1', { kind: 'ping' })).resolves.toEqual({ ok: true });
  });

  it('a worker error keeps its class identity and code across IPC (the raw seam)', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    // NoOwnerError: a real file the flat fixture's project does not own.
    const unowned = (await sup
      .request('ws_1', { kind: 'documentSymbols', file: resolve('package.json') })
      .catch((x: unknown) => x)) as WorkerRemoteError;
    expect(unowned).toBeInstanceOf(WorkerRemoteError);
    expect(unowned.name).toBe('NoOwnerError');
    expect(unowned.remoteName).toBe('NoOwnerError');
    expect(unowned.code).toBe('NoOwner');
    expect(unowned.workspaceId).toBe('ws_1');
    // The message is unchanged: `[ws] <original>` — message-shaped callers are unaffected.
    expect(unowned.message).toMatch(/^\[ws_1\] No registered project owns /);

    // A TypeScript-internal assertion has no class of its own, so it is recognised by shape.
    const internal = (await sup.request('ws_1', { kind: 'boom' }).catch((x: unknown) => x)) as WorkerRemoteError;
    expect(internal).toBeInstanceOf(WorkerRemoteError);
    expect(internal.code).toBe('TsInternal');

    // A request kind the worker does not serve is a named error, not a bare Error.
    const unknown = (await sup.request('ws_1', { kind: 'nope' }).catch((x: unknown) => x)) as WorkerRemoteError;
    expect(unknown.code).toBe('UnknownRequest');
    expect(unknown.name).toBe('UnknownRequestKindError');
  });

  it('a bad TS_MCP_MAX_MATERIALIZED_PROJECTS fails init as InvalidArgument across IPC', async () => {
    vi.stubEnv('TS_MCP_MAX_MATERIALIZED_PROJECTS', 'abc');
    sup = new Supervisor();
    const err = await sup.spawn('ws_1', flat).catch((e: unknown) => e);
    expect(err).toMatchObject({ name: 'InvalidArgumentError', code: 'InvalidArgument' });
    expect((err as Error).message).toMatch(/^\[ws_1\] TS_MCP_MAX_MATERIALIZED_PROJECTS must be a positive integer/);
  });

  it('isolates a hard crash to the crashing workspace', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    await sup.spawn('ws_2', flat);
    await expect(sup.request('ws_1', { kind: 'crash' })).rejects.toThrowError(WorkerCrashError);
    // the sibling is untouched — this is decision 6's whole point
    await expect(sup.request('ws_2', { kind: 'ping' })).resolves.toEqual({ ok: true });
  });

  it('a crashed workspace is unloaded: later requests say so instead of hanging', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    await expect(sup.request('ws_1', { kind: 'crash' })).rejects.toThrowError(WorkerCrashError);
    await expect(sup.request('ws_1', { kind: 'ping' })).rejects.toThrowError(/not loaded/);
  });

  it('a crash error carries the workspace id and the exit code', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const e = (await sup.request('ws_1', { kind: 'crash' }).catch((x: unknown) => x)) as WorkerCrashError;
    expect(e).toBeInstanceOf(WorkerCrashError);
    expect(e.workspaceId).toBe('ws_1');
    expect(e.exitCode).toBe(7);
  });

  it('errors clearly when asked about an unspawned workspace', async () => {
    sup = new Supervisor();
    await expect(sup.request('ws_missing', { kind: 'ping' })).rejects.toThrowError(/not loaded/);
  });

  it('a worker that cannot resolve a supported TypeScript fails spawn with an attributable error and is not left registered', async ({ onTestFinished }) => {
    sup = new Supervisor();
    const refused = createRefusedWorkspace();
    onTestFinished(() => rmSync(refused.root, { recursive: true, force: true }));
    const spawn = sup.spawn('ws_bad', refused.tsconfigPath);
    await expect(spawn).rejects.toThrowError(/^\[ws_bad\] typescript supported range/);
    await expect(spawn).rejects.toThrowError(`; found ${REFUSED_TS_VERSION} (`);
    await expect(sup.request('ws_bad', { kind: 'ping' })).rejects.toThrowError(/not loaded/);
  });

  it('a worker spawned without TS_MCP_DEBUG_KINDS answers the test-only kinds as UnknownRequest', async () => {
    const saved = process.env.TS_MCP_DEBUG_KINDS;
    delete process.env.TS_MCP_DEBUG_KINDS; // fork() snapshots process.env at spawn
    try {
      sup = new Supervisor();
      await sup.spawn('ws_1', flat);
    } finally {
      if (saved !== undefined) process.env.TS_MCP_DEBUG_KINDS = saved;
    }
    for (const kind of ['boom', 'crash']) {
      const e = (await sup.request('ws_1', { kind }).catch((x: unknown) => x)) as WorkerRemoteError;
      expect(e).toBeInstanceOf(WorkerRemoteError);
      expect(e.code).toBe('UnknownRequest');
    }
    // `crash` did not kill it.
    await expect(sup.request('ws_1', { kind: 'ping' })).resolves.toEqual({ ok: true });
  });

  it('unknown request kinds are attributable errors, not silent', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    await expect(sup.request('ws_1', { kind: 'nope' })).rejects.toThrowError(/unknown request kind/);
  });

  it('invalidate bumps script versions in the worker so a same-size write is seen (amendment A2)', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const file = resolve('test/fixtures/flat/src/index.ts');
    const v1 = (await sup.request('ws_1', { kind: 'scriptVersion', file })) as { version: string };
    const v1b = (await sup.request('ws_1', { kind: 'scriptVersion', file })) as { version: string };
    expect(v1b.version).toBe(v1.version);
    await sup.request('ws_1', { kind: 'invalidate', fileNames: [file] });
    const v2 = (await sup.request('ws_1', { kind: 'scriptVersion', file })) as { version: string };
    expect(v2.version).not.toBe(v1.version);
  });
});

describe('worker entry', () => {
  it('a request before init reaches the parent as WorkerNotRunning', async () => {
    const child = fork(resolve('dist/worker/entry.js'), [], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    try {
      const reply = new Promise((done, failed) => {
        child.once('message', done);
        child.once('error', failed);
        child.once('exit', (code) => failed(new Error(`worker exited ${code} before replying`)));
      });
      child.send({ id: 1, kind: 'ping' });
      await expect(reply).resolves.toEqual({
        id: 1,
        error: { name: 'WorkerNotRunningError', code: 'WorkerNotRunning', message: 'worker not initialised' },
      });
    } finally {
      child.kill();
    }
  });
});

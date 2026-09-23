import { fork, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { WorkerErrorCode } from '../core/error-codes.js';

export class WorkerCrashError extends Error {
  constructor(
    readonly workspaceId: string,
    readonly exitCode: number | null,
    readonly stderrTail = '',
  ) {
    super(
      `Worker for ${workspaceId} exited (code ${exitCode}); workspace unloaded. Other workspaces are unaffected.` +
        (stderrTail ? ` Last stderr: ${stderrTail}` : ''),
    );
    this.name = 'WorkerCrashError';
  }
}

/** The wire shape of a worker-side failure (src/worker/entry.ts). */
export type WorkerErrorPayload = { message: string; name: string; code: WorkerErrorCode };

/**
 * A failure raised inside a worker, rebuilt host-side. `name` is the ORIGINAL class name, so
 * `e.name === 'NoOwnerError'` and `e.code === 'NoOwner'` both identify it; `instanceof
 * WorkerRemoteError` still says where it came from. The message is byte-identical to the
 * `[workspaceId] message` form that preceded this class.
 */
export class WorkerRemoteError extends Error {
  readonly code: WorkerErrorCode;
  readonly remoteName: string;

  constructor(readonly workspaceId: string, payload: WorkerErrorPayload) {
    super(`[${workspaceId}] ${payload.message}`);
    this.code = payload.code;
    this.remoteName = payload.name;
    this.name = payload.name;
  }
}

type Pending = { resolve: (v: unknown) => void; reject: (e: unknown) => void };
type Reply = { id: number; result?: unknown; error?: WorkerErrorPayload };

const STDERR_TAIL_BYTES = 2048;

// The compiled worker entry. Tests run this module from src/ (vitest), where only
// the TypeScript sources exist, so fall back to the built dist/ tree; the vitest
// global setup builds it first.
function workerEntry(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [join(here, '..', 'worker', 'entry.js'), join(here, '..', '..', 'dist', 'worker', 'entry.js')];
  const found = candidates.find((c) => existsSync(c));
  if (!found) throw new Error(`Worker entry not found; run "npm run build". Looked in: ${candidates.join(', ')}`);
  return found;
}

// child_process.fork, NOT worker_threads: worker threads share the V8 heap, so
// an OOM there would kill the host and defeat decision 6.
export class Supervisor {
  #workers = new Map<string, ChildProcess>();
  #pending = new Map<string, Map<number, Pending>>();
  #seq = 0;

  async spawn(workspaceId: string, tsconfigPath: string): Promise<{ version: string }> {
    if (this.#workers.has(workspaceId)) throw new Error(`Workspace ${workspaceId} is already loaded.`);
    // stdout is NOT inherited: the host's stdout is the MCP protocol channel.
    const child = fork(workerEntry(), [], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
    const pending = new Map<number, Pending>();
    this.#workers.set(workspaceId, child);
    this.#pending.set(workspaceId, pending);

    // Per CHILD, not per workspace id: a late chunk from a killed/exited child must not leak into
    // (or resurrect state for) a worker later spawned under the same id.
    let stderrTail = '';
    child.stderr?.on('data', (b: Buffer) => {
      stderrTail = (stderrTail + b.toString('utf8')).slice(-STDERR_TAIL_BYTES);
    });

    child.on('message', (m: Reply) => {
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.error !== undefined) p.reject(new WorkerRemoteError(workspaceId, m.error));
      else p.resolve(m.result);
    });

    child.on('exit', (code) => {
      const crash = new WorkerCrashError(workspaceId, code, stderrTail.trim());
      for (const p of pending.values()) p.reject(crash);
      pending.clear();
      // Only unregister if this is still the registered worker (a respawn may have replaced it).
      if (this.#workers.get(workspaceId) === child) {
        this.#workers.delete(workspaceId);
        this.#pending.delete(workspaceId);
      }
    });

    // 'error' fires for spawn/IPC failures; without a listener it would crash the host.
    child.on('error', (e) => {
      for (const p of pending.values()) p.reject(new Error(`[${workspaceId}] worker error: ${e.message}`));
      pending.clear();
      // An 'error' may arrive with no 'exit': a worker we can no longer talk to must not stay registered.
      if (this.#workers.get(workspaceId) === child) {
        this.#workers.delete(workspaceId);
        this.#pending.delete(workspaceId);
        try {
          child.kill();
        } catch {
          /* already gone */
        }
      }
    });

    try {
      return (await this.#send(workspaceId, { kind: 'init', tsconfigPath, workspaceId })) as { version: string };
    } catch (e) {
      this.kill(workspaceId); // never leave a half-initialised worker registered
      throw e;
    }
  }

  /** True while a live worker is registered for this workspace (false after a crash or kill). */
  has(workspaceId: string): boolean {
    return this.#workers.has(workspaceId);
  }

  /** In-flight requests for a workspace (diagnostic seam; 0 when unloaded). */
  pendingCount(workspaceId: string): number {
    return this.#pending.get(workspaceId)?.size ?? 0;
  }

  request<T>(workspaceId: string, req: Record<string, unknown>): Promise<T> {
    return this.#send(workspaceId, req) as Promise<T>;
  }

  #send(workspaceId: string, req: Record<string, unknown>): Promise<unknown> {
    const child = this.#workers.get(workspaceId);
    const pending = this.#pending.get(workspaceId);
    if (!child || !pending) return Promise.reject(new Error(`Workspace ${workspaceId} is not loaded.`));
    const id = ++this.#seq;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      const fail = (err: Error): void => {
        pending.delete(id);
        reject(new Error(`[${workspaceId}] could not reach worker: ${err.message}`));
      };
      try {
        child.send({ id, ...req }, (err) => {
          if (err) fail(err);
        });
      } catch (e) {
        // send can throw synchronously (e.g. a closed channel): never leave the entry behind.
        fail(e instanceof Error ? e : new Error(String(e)));
      }
    });
  }

  kill(workspaceId: string): void {
    const child = this.#workers.get(workspaceId);
    this.#workers.delete(workspaceId);
    this.#pending.delete(workspaceId);
    child?.kill();
  }

  killAll(): void {
    for (const id of [...this.#workers.keys()]) this.kill(id);
  }
}

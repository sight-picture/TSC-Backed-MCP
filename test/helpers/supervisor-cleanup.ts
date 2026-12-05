import type { ChildProcess, fork as nodeFork } from 'node:child_process';
import { rmSync } from 'node:fs';
import { expect, vi } from 'vitest';
import type { Supervisor } from '../../src/host/supervisor.js';

export interface ObservedWorker {
  child: ChildProcess;
  closed: boolean;
}

export function observeWorkerFork(fork: typeof nodeFork, workers: ObservedWorker[]): typeof nodeFork {
  return new Proxy(fork, {
    apply(original, receiver, args) {
      const child = Reflect.apply(original, receiver, args) as ChildProcess;
      const worker = { child, closed: false };
      child.once('close', () => { worker.closed = true; });
      workers.push(worker);
      return child;
    },
  });
}

export async function cleanupSupervisorFixtures(
  supervisors: readonly Supervisor[],
  workers: readonly ObservedWorker[],
  fixtures: readonly string[],
): Promise<void> {
  const failures: unknown[] = [];
  for (const supervisor of supervisors) {
    try {
      supervisor.killAll();
    } catch (error) {
      failures.push(error);
    }
  }

  // killAll signals the child. The close event also waits for its stdio to close.
  const pending = () => workers.filter((worker) => !worker.closed);
  const waitForClose = () => vi.waitFor(
    () => expect(pending().length, 'Fixture workers awaiting close').toBe(0),
    { timeout: 4_000 },
  );
  try {
    await waitForClose();
  } catch (error) {
    failures.push(error);
    // Reap only the captured handles even if normal teardown missed one.
    for (const { child } of pending()) {
      try {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      } catch (killError) {
        failures.push(killError);
      }
    }
    try {
      await waitForClose();
    } catch (reapError) {
      failures.push(reapError);
    }
  }

  if (pending().length === 0) {
    for (const fixture of fixtures) {
      try {
        rmSync(fixture, { recursive: true, force: true });
      } catch (error) {
        failures.push(error);
      }
    }
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, 'Fixture worker teardown failed');
}

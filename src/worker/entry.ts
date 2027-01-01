import { errorCodeOf } from '../core/error-codes.js';
import { workerCancellation } from './context.js';
import { WorkerNotRunningError } from '../core/request-errors.js';
import { handle, initState, type WorkerState } from './handlers.js';

let state: WorkerState | undefined;
const active = new Map<number, AbortController>();

type Msg = { id: number; kind: string; tsconfigPath?: string; [k: string]: unknown };

process.on('message', async (msg: Msg) => {
  if (msg.kind === 'cancel') {
    active.get(msg.id)?.abort();
    return;
  }
  const reply = (payload: Record<string, unknown>) => process.send?.({ id: msg.id, ...payload });
  try {
    if (msg.kind === 'init') {
      state = initState(String(msg.tsconfigPath), String(msg.workspaceId));
      reply({ result: { version: state.version } });
      return;
    }
    if (!state) throw new WorkerNotRunningError('worker not initialised');
    // Per-call boundary: a compiler throw becomes an attributable error and the
    // worker survives. Only a hard crash/OOM takes the process down.
    // `handle` is async and yields mid-diagnostics-pass (setImmediate between files); awaiting it
    // here lets Node dispatch an already-queued 'message' event while this one is paused.
    const controller = new AbortController();
    active.set(msg.id, controller);
    reply({ result: await workerCancellation.run(controller.signal, handle, state, msg) });
  } catch (e) {
    // Structured clone drops the prototype, so the class itself cannot cross the channel:
    // send its identity (name + code) alongside the message and let the host rebuild a typed
    // error. The message stays exactly what it was, so message-shaped callers are unaffected.
    reply({
      error: {
        message: e instanceof Error ? e.message : String(e),
        name: e instanceof Error ? e.name : 'Error',
        code: errorCodeOf(e),
      },
    });
  } finally {
    active.delete(msg.id);
  }
});

// The host is our only parent: if the IPC channel closes the host is gone, so exit
// rather than linger as an orphaned compiler process holding a heap.
process.on('disconnect', () => process.exit(0));

import { handle, initState, type WorkerState } from './handlers.js';

let state: WorkerState | undefined;

type Msg = { id: number; kind: string; tsconfigPath?: string; [k: string]: unknown };

process.on('message', async (msg: Msg) => {
  const reply = (payload: Record<string, unknown>) => process.send?.({ id: msg.id, ...payload });
  try {
    if (msg.kind === 'init') {
      state = initState(String(msg.tsconfigPath), String(msg.workspaceId));
      reply({ result: { version: state.version } });
      return;
    }
    if (!state) throw new Error('worker not initialised');
    // Per-call boundary: a compiler throw becomes an attributable error and the
    // worker survives. Only a hard crash/OOM takes the process down.
    // `handle` is async and yields mid-diagnostics-pass (setImmediate between files); awaiting it
    // here lets Node dispatch an already-queued 'message' event while this one is paused.
    reply({ result: await handle(state, msg) });
  } catch (e) {
    reply({ error: e instanceof Error ? e.message : String(e) });
  }
});

// The host is our only parent: if the IPC channel closes the host is gone, so exit
// rather than linger as an orphaned compiler process holding a heap.
process.on('disconnect', () => process.exit(0));

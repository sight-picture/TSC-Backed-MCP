import { AsyncLocalStorage } from 'node:async_hooks';

const current = new AsyncLocalStorage<{ kind: string; signal: AbortSignal }>();

export function cancellationFor(kind: unknown): AbortSignal | undefined {
  const scope = current.getStore();
  return scope && scope.kind === kind ? scope.signal : undefined;
}

// The SDK aborts every handler synchronously just before onclose. Let that close
// seal admission first so EOF drains accepted work instead of cancelling it.
export async function runCancelable<T>(
  kind: string,
  source: AbortSignal,
  closing: () => boolean,
  invoke: () => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const forward = () => queueMicrotask(() => {
    if (!closing()) controller.abort();
  });
  if (source.aborted) forward();
  else source.addEventListener('abort', forward, { once: true });
  try {
    return await current.run({ kind, signal: controller.signal }, invoke);
  } finally {
    source.removeEventListener('abort', forward);
  }
}

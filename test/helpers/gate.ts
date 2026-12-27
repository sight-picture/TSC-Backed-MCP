export function gate() {
  let open!: () => void;
  const wait = new Promise<void>(resolve => { open = resolve; });
  return {
    wait,
    open,
    // Surface an early request failure instead of waiting forever for a signal it cannot send.
    reached: (request: Promise<unknown>) => Promise.race([
      wait,
      request.then(() => { throw new Error('Request finished before reaching the gate'); }),
    ]),
  };
}

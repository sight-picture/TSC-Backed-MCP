import { closeSync, fstatSync, openSync, readFileSync, type Stats } from 'node:fs';

/**
 * Read-only access to ONE file through ONE open handle: `stat` (taken from the handle) and `read()`
 * describe the same file even if the path is swapped between the two calls, which a path-based
 * `statSync` + `readFileSync` pair does not guarantee (CodeQL js/file-system-race).
 *
 * Hard-codes the `'r'` flag: this module never writes. It is the one read-only `openSync` user outside
 * file-writer.ts, so test/structural/guards.test.ts exempts it by name and pins that.
 *
 * `read` is only valid inside `use`; the handle is closed when `use` returns or throws. Open failures
 * (ENOENT, EISDIR, EACCES, ...) propagate to the caller.
 */
export function withReadHandle<T>(path: string, use: (stat: Stats, read: () => Buffer) => T): T {
  const fd = openSync(path, 'r');
  try {
    return use(fstatSync(fd), () => readFileSync(fd));
  } finally {
    closeSync(fd);
  }
}

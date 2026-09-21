import { dirname } from 'node:path';
import { resolveTypeScript } from '../compiler/resolve-typescript.js';
import { ScriptVersions } from '../compiler/snapshot-host.js';

export type WorkerState = {
  tsconfigPath: string;
  version: string;
  ts: unknown;
  versions: ScriptVersions;
};

export function initState(tsconfigPath: string): WorkerState {
  const r = resolveTypeScript(dirname(tsconfigPath));
  return { tsconfigPath, version: r.version, ts: r.ts, versions: new ScriptVersions() };
}

export type WorkerRequest = { kind: string; [k: string]: unknown };

export function handle(state: WorkerState, req: WorkerRequest): unknown {
  switch (req.kind) {
    case 'ping':
      return { ok: true };
    case 'info':
      return { version: state.version, tsconfigPath: state.tsconfigPath };
    case 'scriptVersion':
      return { version: state.versions.version(String(req.file)) };
    case 'invalidate': {
      // Amendment A2: every apply/revert tells the worker which files it wrote so
      // mtime+size versioning cannot serve pre-edit text for a same-size, same-tick write.
      const files = req.fileNames;
      if (!Array.isArray(files)) throw new Error('invalidate requires fileNames: string[]');
      for (const f of files) state.versions.bump(String(f));
      return { invalidated: files.length };
    }
    case 'boom':
      throw new Error('Debug Failure. Simulated compiler assertion.');
    case 'crash':
      process.exit(7); // simulates an OOM / hard death
    // eslint-disable-next-line no-fallthrough
    default:
      throw new Error(`unknown request kind: ${req.kind}`);
  }
}

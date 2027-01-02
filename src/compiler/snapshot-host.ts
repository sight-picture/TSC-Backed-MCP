import { createHash } from 'node:crypto';
import { withReadHandle } from '../core/read-handle.js';

const MISSING = 'missing';

type Hashed = { mtimeMs: number; size: number; hash: string };

// There are no "open files" here: the disk moves between calls, including from
// our own applies and from peer sessions. Version by CONTENT, checked on demand,
// so the LanguageService rebuilds incrementally when something changed.
//
// Why content, not mtime+size: TypeScript deduplicates byte-identical package
// copies (same name+version under different nested node_modules) into one
// redirect SourceFile that carries the TARGET file's version, then checks it
// against getScriptVersion(redirect path) in isProgramUptoDate. Copies installed
// at different times have different mtimes, so an mtime-based version never
// matched and every LanguageService call rebuilt the whole program. A content
// hash is equal for identical bytes at any path.
//
// Cost: the hash is cached per path and recomputed only when mtime or size
// moves, so the steady state is one statSync per file per sync.
//
// KNOWN LIMITATION: because the cache is keyed on mtime+size, a same-size edit
// that lands within the filesystem's mtime granularity reuses the stale hash and
// the version does not change. Every apply() that writes to disk MUST call
// bump() on the files it modified: bump() drops the cached hash (so the next
// read re-hashes the real bytes) and advances a forced counter, so the version
// changes even when the written bytes happen to be identical.
export class ScriptVersions {
  #revision = 0;

  get revision(): number {
    return this.#revision;
  }

  #forced = new Map<string, number>();
  #hashes = new Map<string, Hashed>();

  bump(fileName: string): void {
    this.#revision++;
    this.#forced.set(fileName, (this.#forced.get(fileName) ?? 0) + 1);
    this.#hashes.delete(fileName);
  }

  version(fileName: string): string {
    const forced = this.#forced.get(fileName) ?? 0;
    try {
      // One handle for stat + read: they describe the same file even if the path is swapped between them.
      return withReadHandle(fileName, (s, read) => {
        let cached = this.#hashes.get(fileName);
        if (!cached || cached.mtimeMs !== s.mtimeMs || cached.size !== s.size) {
          const hash = createHash('sha1').update(read()).digest('hex');
          cached = { mtimeMs: s.mtimeMs, size: s.size, hash };
          this.#hashes.set(fileName, cached);
        }
        return `${cached.hash}:${forced}`;
      });
    } catch {
      this.#hashes.delete(fileName);
      return `${MISSING}:${forced}`;
    }
  }
}

export type HostConfig = {
  getScriptFileNames: () => string[];
  getScriptVersion: (f: string) => string;
  getCurrentDirectory: () => string;
};

// `getFileNames` is called on EVERY getScriptFileNames: the project's file set moves when files
// are created or deleted, so the host must never close over a captured array (C1).
export function createHostConfig(
  getFileNames: () => string[],
  currentDirectory: string,
  versions: ScriptVersions,
): HostConfig {
  return {
    getScriptFileNames: getFileNames,
    getScriptVersion: (f) => versions.version(f),
    getCurrentDirectory: () => currentDirectory,
  };
}

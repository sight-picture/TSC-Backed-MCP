import { statSync } from 'node:fs';

const MISSING = 'missing';

// There are no "open files" here: the disk moves between calls, including from
// our own applies and from peer sessions. Version by mtime+size, checked on
// demand, so the LanguageService rebuilds incrementally when something changed.
//
// KNOWN LIMITATION: mtime+size versioning has a blind spot when a same-size
// edit lands within the filesystem's mtime granularity. If content changes but
// both mtime and size remain identical, the version will not change. Every
// apply() that writes to disk MUST call bump() on the files it modified to
// ensure downstream LanguageService picks up the change.
export class ScriptVersions {
  #forced = new Map<string, number>();

  bump(fileName: string): void {
    this.#forced.set(fileName, (this.#forced.get(fileName) ?? 0) + 1);
  }

  version(fileName: string): string {
    const forced = this.#forced.get(fileName) ?? 0;
    try {
      const s = statSync(fileName);
      return `${s.mtimeMs}:${s.size}:${forced}`;
    } catch {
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

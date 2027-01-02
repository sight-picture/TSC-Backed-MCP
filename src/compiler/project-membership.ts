import { createHash } from 'node:crypto';
import type { TsModule, TsProgram, TsSys } from './ts-types.js';
import type { ScriptVersions } from './snapshot-host.js';

type Reads = Omit<TsSys, 'useCaseSensitiveFileNames'> & {
  getScriptVersion(file: string): string;
};
type Input = string | number | readonly string[] | undefined;
type Answer = string | boolean | string[] | undefined;
type Observation = { operation: keyof Reads; args: Input[]; digest: string };

export type Membership = {
  generation: number;
  revision: number;
  names: string[];
  reads: Observation[];
};

// Preserve exact UTF-16 code units (including lone surrogates) and ordered list boundaries.
function digest(value: Answer): string {
  if (value === undefined || typeof value === 'boolean') return String(value);
  const hash = createHash('sha256');
  if (typeof value === 'string') hash.update('s').update(value, 'utf16le');
  else hash.update('a').update(JSON.stringify(value), 'utf16le');
  return hash.digest('hex');
}

function supported(arg: unknown): boolean {
  return arg === undefined || typeof arg === 'string' || Number.isSafeInteger(arg) ||
    (Array.isArray(arg) && arg.every(item => typeof item === 'string'));
}

function readers(ts: TsModule, versions: ScriptVersions): Reads {
  const { fileExists, readFile, readDirectory, directoryExists, getDirectories } = ts.sys;
  return { fileExists, readFile, readDirectory, directoryExists, getDirectories,
    getScriptVersion: file => versions.version(file) };
}

// The service can outlive the first sync. Detach the recording map as soon as that sync ends.
export class ColdTrace {
  #reads: Map<string, Observation> | undefined = new Map();

  constructor(private readonly generation: number, private readonly revision: number) {}

  observe(ts: TsModule, versions: ScriptVersions): Reads {
    const operations = readers(ts, versions);
    const wrap = <A extends Input[], R extends Answer>(operation: keyof Reads, read: (...args: A) => R) =>
      (...args: A): R => {
        if (!this.#reads) return read(...args);
        let value: R;
        try {
          value = read(...args);
        } catch (error) {
          this.cancel();
          throw error;
        }
        if (!args.every(supported) ||
          (operation === 'getScriptVersion' && String(value).startsWith('missing:')) ||
          (typeof value !== 'boolean' && !supported(value))) {
          this.cancel();
          return value;
        }
        const key = JSON.stringify([operation, ...args]);
        const previous = this.#reads.get(key);
        const result = digest(value);
        if (previous && previous.digest !== result) this.cancel();
        else if (!previous) this.#reads.set(key, { operation, args: structuredClone(args), digest: result });
        return value;
      };
    return {
      fileExists: wrap('fileExists', operations.fileExists),
      readFile: wrap('readFile', operations.readFile),
      readDirectory: wrap('readDirectory', operations.readDirectory),
      directoryExists: wrap('directoryExists', operations.directoryExists),
      getDirectories: wrap('getDirectories', operations.getDirectories),
      getScriptVersion: wrap('getScriptVersion', operations.getScriptVersion),
    };
  }

  cancel(): void {
    this.#reads = undefined;
  }

  finish(program: TsProgram): Membership | undefined {
    if (!this.#reads) return undefined;
    const reads = [...this.#reads.values()];
    this.cancel();
    return { generation: this.generation, revision: this.revision, reads,
      names: program.getSourceFiles().map(source => source.fileName) };
  }
}

export function unchanged(membership: Membership, ts: TsModule, versions: ScriptVersions, generation: number): boolean {
  if (membership.generation !== generation || membership.revision !== versions.revision) return false;
  const operations = readers(ts, versions);
  return membership.reads.every(({ operation, args, digest: expected }) =>
    digest(Reflect.apply(operations[operation], operations, args)) === expected);
}

// Without a host case callback the LS defaults to insensitive even on a case-sensitive volume.
export function lexicalMatch(ts: TsModule, cwd: string, names: string[]): ((file: string) => boolean) | undefined {
  const helpers = ts as TsModule & {
    createGetCanonicalFileName?: (sensitive: boolean) => (name: string) => string;
    getNormalizedAbsolutePath?: (file: string, cwd: string) => string;
  };
  const absolute = helpers.getNormalizedAbsolutePath;
  if (typeof absolute !== 'function' || typeof helpers.createGetCanonicalFileName !== 'function') return undefined;
  const canonical = helpers.createGetCanonicalFileName(false);
  const key = (file: string) => canonical(absolute(file, cwd));
  const members = new Set(names.map(key));
  return file => members.has(key(file));
}

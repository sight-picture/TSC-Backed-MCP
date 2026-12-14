import { readdirSync, realpathSync, statSync, type Dirent } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import type { ConfigNode } from '../core/tsconfig-graph.js';
import { normalizePath, pathKey } from '../core/paths.js';
import { InvalidTsconfigError } from '../core/request-errors.js';

type Ts = any; // the dynamically loaded instance; shape is guarded by TsApi

// What a config-derived node was computed from, as stat stamps taken when it was read. A tsconfig's
// node (fileNames/options/references) is a pure function of (a) the config files the parse read
// (the tsconfig plus its `extends` chain) and (b) the directory listings its include globs matched
// against. (a) is stamped by mtime+size; (b) by directory mtime, which moves when an entry is
// created, deleted or renamed in it (not when a file's content changes, which cannot alter the
// file set). `null` stamps an absent path: it appearing is a change too.
//
// Limit: a filesystem with coarse mtimes (HFS+ 1s, some network shares; NTFS/ext4/APFS are fine)
// can miss a create in the same second as the previous read. The next change in that directory,
// an `invalidate`, or a repeat `workspace_load` (`reload`) recovers it.
export type ConfigInputs = {
  files: { path: string; stamp: FileStamp | null }[];
  dirs: { path: string; mtimeMs: number | null }[];
  /** A stamped path changed while the parse ran: the node may predate it, so never trust it. */
  stale: boolean;
};
type FileStamp = { mtimeMs: number; size: number };

// Directories TypeScript's own wildcard matching never descends into implicitly (`**`/`*` skip
// them), so a change inside them cannot alter a globbed file set.
const IMPLICITLY_EXCLUDED = new Set(['node_modules', 'bower_components', 'jspm_packages']);
const RECURSIVE = 1; // ts.WatchDirectoryFlags.Recursive (stable public enum value)
export const RACE_MARGIN_MS = 32; // two Windows timer ticks; see the `stale` computation

function fileStamp(p: string): FileStamp | null {
  const s = statSync(p, { throwIfNoEntry: false });
  return s ? { mtimeMs: s.mtimeMs, size: s.size } : null;
}

function dirMtime(p: string): number | null {
  return statSync(p, { throwIfNoEntry: false })?.mtimeMs ?? null;
}

// Stamp `dir` and, when `recursive`, every directory below it that a TypeScript include glob could
// match. Symlinked/junctioned directories are followed (ts.sys.readDirectory follows them too),
// with a realpath guard against link cycles.
type DirStamp = ConfigInputs['dirs'][number];

function stampDirs(dir: string, recursive: boolean, out: Map<string, DirStamp>, seen: Set<string>): void {
  const key = pathKey(dir);
  if (out.has(key)) return;
  const mtimeMs = dirMtime(dir);
  out.set(key, { path: dir, mtimeMs });
  if (!recursive || mtimeMs === null) return;
  let real: string;
  let entries: Dirent[];
  try {
    real = pathKey(realpathSync(dir));
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return; // not a readable directory: TypeScript's own directory walk skips it the same way
  }
  if (seen.has(real)) return;
  seen.add(real);
  for (const e of entries) {
    if (e.name.startsWith('.') || IMPLICITLY_EXCLUDED.has(e.name)) continue;
    const child = resolve(dir, e.name);
    const isDir = e.isDirectory() || (e.isSymbolicLink() && statSync(child, { throwIfNoEntry: false })?.isDirectory() === true);
    if (isDir) stampDirs(child, true, out, seen);
  }
}

// An include spec with no wildcard and a file extension ("late.ts") matches one file by name. It
// yields no wildcardDirectories entry, yet that file appearing changes fileNames, so its directory
// is stamped. (`files` entries need nothing: TypeScript lists them whether or not they exist.)
function literalIncludeDirs(basePath: string, includes: readonly string[] | undefined): string[] {
  return (includes ?? [])
    .filter((s) => !/[*?]/.test(s) && basename(s).includes('.'))
    .map((s) => dirname(resolve(basePath, s)));
}

/**
 * Resolve one `references[].path` of the config at `configPath` as TypeScript does: relative to the
 * config's directory, naming either a directory (its tsconfig.json) or a config file.
 */
export function resolveReferencePath(ts: Ts, configPath: string, refPath: string): string {
  return normalizePath(ts.resolveProjectReferencePath({ path: resolve(dirname(configPath), refPath) }));
}

function isReferenceList(refs: unknown): refs is { path: string }[] {
  return Array.isArray(refs) && refs.every((r) => typeof (r as { path?: unknown } | null)?.path === 'string');
}

// `fileNames` MUST come from parseJsonConfigFileContent (config-derived roots), never
// from program.getSourceFiles(): ownership routing counts roots, and files pulled in
// only through imports must not become owned.
export function readConfigTracked(ts: Ts) {
  return (p: string): { node: ConfigNode; inputs: ConfigInputs } => {
    const startedMs = Date.now();
    const readPaths = new Set<string>();
    const readFile = (f: string, enc?: string): string | undefined => {
      readPaths.add(f);
      return ts.sys.readFile(f, enc);
    };
    const literalDirs: string[] = [];
    // The parse host is ts.sys with its reads observed: readFile sees the tsconfig and every config
    // in its `extends` chain; readDirectory sees the include specs a literal-file include came from.
    const host = {
      ...ts.sys,
      readFile,
      readDirectory: (path: string, exts?: readonly string[], excl?: readonly string[], incl?: readonly string[], depth?: number) => {
        literalDirs.push(...literalIncludeDirs(path, incl));
        return ts.sys.readDirectory(path, exts, excl, incl, depth);
      },
    };
    const read = ts.readConfigFile(p, readFile);
    if (read.error) {
      throw new InvalidTsconfigError(normalizePath(p), ts.flattenDiagnosticMessageText(read.error.messageText, '\n'));
    }
    const refs: unknown = read.config.references ?? [];
    if (!isReferenceList(refs)) {
      throw new InvalidTsconfigError(normalizePath(p), '"references" must be an array of {"path": string} objects');
    }
    const base = dirname(p);
    const parsed = ts.parseJsonConfigFileContent(read.config, host, base);
    const node: ConfigNode = {
      path: normalizePath(p),
      references: refs.map((r) => resolveReferencePath(ts, p, r.path)),
      fileNames: parsed.fileNames.map(normalizePath),
      options: parsed.options,
    };

    const stamped = new Map<string, DirStamp>();
    const seen = new Set<string>();
    const wildcard = (parsed.wildcardDirectories ?? {}) as Record<string, number>;
    for (const [dir, flags] of Object.entries(wildcard)) stampDirs(dir, (flags & RECURSIVE) !== 0, stamped, seen);
    for (const dir of literalDirs) stampDirs(dir, false, stamped, seen);
    const dirs = [...stamped.values()];
    const files = [...readPaths].map((f) => ({ path: f, stamp: fileStamp(f) }));
    // Stamps are taken AFTER the parse, so a write racing it could be stamped yet missing from the
    // node. Anything stamped at or after the parse began is suspect: re-read next time. Filesystem
    // timestamps come from a clock that can lag the wall clock by a timer tick (15.6ms on Windows),
    // hence the margin.
    const suspectFrom = startedMs - RACE_MARGIN_MS;
    const stale =
      files.some((f) => f.stamp !== null && f.stamp.mtimeMs >= suspectFrom) ||
      dirs.some((d) => d.mtimeMs !== null && d.mtimeMs >= suspectFrom);
    return { node, inputs: { files, dirs, stale } };
  };
}

/** True when every stamped input still stats the same: the node read from them is still current. */
export function inputsUnchanged(inputs: ConfigInputs): boolean {
  if (inputs.stale) return false;
  for (const f of inputs.files) {
    const now = fileStamp(f.path);
    if (now === null || f.stamp === null) {
      if (now !== f.stamp) return false;
    } else if (now.mtimeMs !== f.stamp.mtimeMs || now.size !== f.stamp.size) {
      return false;
    }
  }
  return inputs.dirs.every((d) => dirMtime(d.path) === d.mtimeMs);
}

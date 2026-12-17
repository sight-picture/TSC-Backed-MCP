import { randomBytes } from 'node:crypto';
import { chmodSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { hashContent } from '../core/hash.js';
import { pathKey } from '../core/paths.js';
import type { UndoRecord } from '../core/types.js';

export type UndoState = { records: UndoRecord[]; seq: number };

// A session scratchpad, never the repo (design: ai_docs/design/2026-09-21-tsc-mcp-design.md:254).
// Mirrors TS_MCP_READONLY (file-writer.ts:40): an env var override, with a sane default.
// The default lives in the shared temp dir, so on POSIX it is per-user (a fixed name in a world-writable
// /tmp could be pre-created by another user) and ensureStateDir() proves it is ours and private.
// Windows' tmpdir() is already per-user.
export function stateDir(): string {
  if (process.env.TS_MCP_STATE_DIR) return process.env.TS_MCP_STATE_DIR;
  const uid = typeof process.getuid === 'function' ? process.getuid() : undefined;
  return join(tmpdir(), uid === undefined ? 'tsc-mcp-undo' : `tsc-mcp-undo-${uid}`);
}

/** Create the state dir 0o700 and, on POSIX, refuse one that is a symlink or owned by someone else. */
function ensureStateDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (typeof process.getuid !== 'function') return;
  const st = lstatSync(dir);
  if (!st.isDirectory() || st.uid !== process.getuid()) {
    throw new Error(`state dir ${dir} is not a directory owned by the current user`);
  }
  if ((st.mode & 0o077) !== 0) chmodSync(dir, 0o700);
}

// Keyed by pathKey(configPath), NOT workspaceId: `ws_N` is an in-process counter reassigned from 0
// on every restart (workspace-registry.ts), so it cannot identify "the same workspace" across processes.
function stateFile(configPath: string): string {
  return join(stateDir(), `${hashContent(pathKey(configPath))}.json`);
}

function isUndoState(v: unknown): v is UndoState {
  return (
    typeof v === 'object' &&
    v !== null &&
    Array.isArray((v as { records?: unknown }).records) &&
    typeof (v as { seq?: unknown }).seq === 'number'
  );
}

/** Missing or corrupt state is a cold start, never an error: returns undefined, never throws. */
export function loadUndoState(configPath: string): UndoState | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(stateFile(configPath), 'utf8'));
    return isUndoState(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Best-effort: a failed persist must not turn a successful apply/revert into a thrown error
 * (same principle as `invalidate` in host/apply.ts — the disk change already happened). It is
 * flagged rather than swallowed: returns `[]` on success, or a single warning string on failure,
 * which the caller folds into the `ApplyResult.warnings` channel. An unwritable state dir would
 * otherwise make every later restart start cold with no undo history, silently.
 */
export function saveUndoState(configPath: string, records: readonly UndoRecord[], seq: number): string[] {
  try {
    const file = stateFile(configPath);
    ensureStateDir(dirname(file));
    // Exclusive create (never follows a pre-planted path) at 0o600, then rename into place so a reader
    // never sees a torn file.
    const tmp = `${file}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
    try {
      writeFileSync(tmp, JSON.stringify({ records, seq }), { encoding: 'utf8', flag: 'wx', mode: 0o600 });
      renameSync(tmp, file);
    } catch (e) {
      rmSync(tmp, { force: true });
      throw e;
    }
    return [];
  } catch (e) {
    return [`could not persist undo state: ${e instanceof Error ? e.message : String(e)}`];
  }
}

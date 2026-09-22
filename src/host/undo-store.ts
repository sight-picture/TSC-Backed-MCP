import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { hashContent } from '../core/hash.js';
import { pathKey } from '../core/paths.js';
import type { UndoRecord } from '../core/types.js';

export type UndoState = { records: UndoRecord[]; seq: number };

// A session scratchpad, never the repo (design: ai_docs/design/2026-09-21-tsc-mcp-design.md:254).
// Mirrors TS_MCP_READONLY (file-writer.ts:40): an env var override, with a sane default.
function stateDir(): string {
  return process.env.TS_MCP_STATE_DIR ?? join(tmpdir(), 'tsc-mcp-undo');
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
 * (same principle as `invalidate` in host/apply.ts — the disk change already happened).
 */
export function saveUndoState(configPath: string, records: readonly UndoRecord[], seq: number): void {
  try {
    const file = stateFile(configPath);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ records, seq }), 'utf8');
  } catch {
    // ignore — see doc comment above
  }
}

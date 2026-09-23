import { PathEscapeError, assertWithinRoot, normalizePath } from '../core/paths.js';
import {
  groupUsage,
  type Capped,
  type FailedProject,
  type RawHit,
  type Relativizer,
  type UsageEnvelope,
} from '../core/results.js';

// Host-side shaping: turns the worker's raw answers into the agent-facing envelope. The worker
// holds the source text and returns absolute paths; only here is the workspace root known.

export function relativizer(rootDir: string): Relativizer {
  const root = normalizePath(rootDir);
  return (file) => {
    const f = normalizePath(file);
    try {
      assertWithinRoot(f, root);
    } catch (e) {
      // Reads are ANSWERED for files outside the root (a sibling-include is legitimate) but flagged.
      if (e instanceof PathEscapeError) return { path: f, external: true };
      throw e;
    }
    return { path: f.slice(root.length).replace(/^\/+/, ''), external: false };
  };
}

export type At = { line: number; character: number };

export type RawUsage = Capped<RawHit> & {
  at?: At;
  occurrences?: number;
  projects?: string[];
  project?: string;
  failed?: FailedProject[];
};

export type UsageResult = UsageEnvelope & { at?: At; occurrences?: number; queriedFileExternal?: true };

export function usageResult(raw: RawUsage, rootDir: string, queriedFile?: string): UsageResult {
  const rel = relativizer(rootDir);
  const projects = (raw.projects ?? (raw.project ? [raw.project] : undefined))?.map((p) => rel(p).path);
  const failed = raw.failed?.map((f) => ({ ...f, project: rel(f.project).path }));
  return {
    ...groupUsage(raw, { rel, projects, failed }),
    ...(raw.at ? { at: raw.at } : {}),
    ...(raw.occurrences ? { occurrences: raw.occurrences } : {}),
    ...(queriedFile !== undefined && rel(queriedFile).external ? { queriedFileExternal: true as const } : {}),
  };
}

export type RawSymbol = { name: string; kind: string; start: number; line: number; text: string; occ?: number };
export type RawSymbols = { symbols: RawSymbol[]; importsOmitted: number; total: number; omitted: number; truncated: boolean };

export function symbolsResult(raw: RawSymbols, rootDir: string, queriedFile?: string) {
  return {
    symbols: raw.symbols.map((s) => ({
      name: s.name,
      kind: s.kind,
      line: s.line,
      text: s.text,
      ...(s.occ !== undefined && s.occ > 1 ? { occ: s.occ } : {}),
    })),
    importsOmitted: raw.importsOmitted,
    total: raw.total,
    omitted: raw.omitted,
    truncated: raw.truncated,
    ...(queriedFile !== undefined && relativizer(rootDir)(queriedFile).external ? { queriedFileExternal: true as const } : {}),
  };
}

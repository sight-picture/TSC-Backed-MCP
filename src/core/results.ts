import { capList } from './caps.js';
import { belowRoot, pathKey, rootSpellings } from './paths.js';

// Result shaping shared by every usage-style tool. The worker returns flat absolute `RawHit`s
// (it holds the source text); the host relativizes and groups them into the agent-facing envelope.

export const USAGE_DEFAULT_CAP = 100;

export type RawHit = {
  file: string;
  start: number;
  length: number;
  line: number;
  character: number;
  text: string;
  src: string;
  /** Which occurrence of `text` on its line this is; present only when it is 2 or more. */
  occ?: number;
  /** The compiler's ScriptElementKind for the span; present only when the compiler reports one. */
  kind?: string;
  /** A write access; present only when true. */
  w?: true;
};

/** A `type_hierarchy` ancestor: how it is reached from the queried type, and at what depth. */
export type SuperRef = RawHit & { kind: 'class' | 'interface'; rel: 'extends' | 'implements'; depth: number };

/** A `symbol_search` hit. */
export type SymbolItem = { name: string; kind: string; container?: string; file: string; start: number; line: number; occ?: number };

export type Hit = { line: number; text: string; src: string; kind?: string; occ?: number; w?: true };
export type FailedProject = { project: string; code: string; message: string };
export type Relativizer = (file: string) => { path: string; external: boolean };

export type UsageEnvelope = {
  results: Record<string, Hit[]>;
  total: number;
  omitted: number;
  truncated: boolean;
  projects?: string[];
  failed?: FailedProject[];
  external?: string[];
};

/** Concatenate, drop duplicates (same file, start and length; first wins), sort by file then start. */
export function mergeHits(...lists: RawHit[][]): RawHit[] {
  const seen = new Map<string, RawHit>();
  for (const list of lists) {
    for (const h of list) {
      const key = `${pathKey(h.file)}:${h.start}:${h.length}`;
      if (!seen.has(key)) seen.set(key, h);
    }
  }
  return [...seen.values()].sort((a, b) => {
    const ka = pathKey(a.file);
    const kb = pathKey(b.file);
    return ka < kb ? -1 : ka > kb ? 1 : a.start - b.start;
  });
}

function toHit(h: RawHit): Hit {
  return {
    line: h.line,
    text: h.text,
    src: h.src,
    ...(h.kind ? { kind: h.kind } : {}),
    ...(h.occ !== undefined && h.occ > 1 ? { occ: h.occ } : {}),
    ...(h.w ? { w: true as const } : {}),
  };
}

export type Capped<T> = { items: T[]; total: number; omitted: number; truncated: boolean };

/**
 * Stable partition: hits under `rootDir` first, then the rest, each keeping the merged
 * (pathKey, start) order. Ordering only: a lexical test against the root's spellings, no realpath
 * per hit.
 */
function inRootFirst(hits: RawHit[], rootDir: string): RawHit[] {
  const roots = rootSpellings(rootDir);
  const inRoot: RawHit[] = [];
  const outside: RawHit[] = [];
  for (const h of hits) (belowRoot(h.file, roots) !== undefined ? inRoot : outside).push(h);
  return [...inRoot, ...outside];
}

/**
 * The worker's step: dedup across projects, THEN cap, so `total` is the true post-dedup count.
 * With `rootDir`, in-root hits are ordered ahead of external ones BEFORE the cap: merged order is by
 * absolute path, so an external file (e.g. a parent `node_modules`) could otherwise consume the cap.
 */
export function capHits(hits: RawHit[], cap?: number, rootDir?: string): Capped<RawHit> {
  const merged = mergeHits(hits);
  const c = capList(rootDir === undefined ? merged : inRootFirst(merged, rootDir), cap ?? USAGE_DEFAULT_CAP);
  return { items: c.items, total: c.total, omitted: c.omitted, truncated: c.truncated };
}

export function shapeUsage(
  hits: RawHit[],
  opts: { cap?: number; rel: Relativizer; projects?: string[]; failed?: FailedProject[] },
): UsageEnvelope {
  return groupUsage(capHits(hits, opts.cap), opts);
}

/** The host's step: group by relative path. Trusts the worker's totals; never re-caps. */
export function groupUsage(
  capped: Capped<RawHit>,
  opts: { rel: Relativizer; projects?: string[]; failed?: FailedProject[] },
): UsageEnvelope {
  // Two ordered buckets, in-root groups first and out-of-root (absolute-path) groups last: hits
  // arrive sorted by ABSOLUTE path, so an external file could otherwise sort ahead of the workspace's own.
  const inRoot = new Map<string, Hit[]>();
  const outside = new Map<string, Hit[]>();
  for (const h of capped.items) {
    const { path, external: isExternal } = opts.rel(h.file);
    const bucket = isExternal ? outside : inRoot;
    const list = bucket.get(path);
    if (list) list.push(toHit(h));
    else bucket.set(path, [toHit(h)]);
  }
  // null-prototype: a path segment can never collide with Object.prototype members
  const results = Object.create(null) as Record<string, Hit[]>;
  for (const [path, list] of [...inRoot, ...outside]) results[path] = list;
  const external = [...outside.keys()];
  return {
    results,
    total: capped.total,
    omitted: capped.omitted,
    truncated: capped.truncated,
    ...(opts.projects ? { projects: opts.projects } : {}),
    ...(opts.failed && opts.failed.length > 0 ? { failed: opts.failed } : {}),
    ...(external.length > 0 ? { external } : {}),
  };
}

/** Dedup symbols on file+start (first wins). Order is the compiler's own ranking and is preserved. */
export function dedupSymbols<T extends { file: string; start: number }>(items: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const it of items) {
    const key = `${pathKey(it.file)}:${it.start}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(it);
  }
  return out;
}

export function pickDirections<T>(
  direction: 'callers' | 'callees' | 'both',
  callers: T,
  callees: T,
): { callers?: T; callees?: T } {
  return {
    ...(direction !== 'callees' ? { callers } : {}),
    ...(direction !== 'callers' ? { callees } : {}),
  };
}

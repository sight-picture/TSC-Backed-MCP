import type { ProjectHost } from '../../compiler/project.js';
import type { TsDocSpan } from '../../compiler/ts-types.js';
import { normalizePath, parentDir, pathKey } from '../../core/paths.js';
import { capHits, type FailedProject, type RawHit } from '../../core/results.js';
import {
  healthy,
  hitFactory,
  locate,
  readerOf,
  readFanout,
  refreshProjects,
  resolveReader,
  type WorkerRequest,
  type WorkerState,
} from '../context.js';

/** A compiler span. `kind` is the ScriptElementKind, present on definition/implementation locations. */
export type Span = TsDocSpan & { isWriteAccess?: boolean; kind?: string };

type Keep = (span: Span, hit: RawHit, p: ProjectHost) => boolean;
export type QueryOpts = { keep?: Keep; skipSelf?: boolean };

export type UsageRaw = ReturnType<typeof capHits> & {
  at: { line: number; character: number };
  occurrences?: number;
  projects?: string[];
  project?: string;
  failed?: FailedProject[];
};

function isSelf(file: string, position: number, span: Span): boolean {
  return (
    pathKey(normalizePath(span.fileName)) === pathKey(file) &&
    position >= span.textSpan.start &&
    position <= span.textSpan.start + span.textSpan.length
  );
}

export function collect(
  p: ProjectHost,
  spans: readonly Span[],
  file: string,
  position: number,
  mk: ReturnType<typeof hitFactory>,
  opts: QueryOpts,
  into: RawHit[],
): void {
  for (const span of spans) {
    if (opts.skipSelf && isSelf(file, position, span)) continue;
    const hit: RawHit = {
      ...mk(p, span.fileName, span.textSpan.start, span.textSpan.length, span.isWriteAccess === true),
      ...(span.kind ? { kind: span.kind } : {}),
    };
    if (opts.keep && !opts.keep(span, hit, p)) continue;
    into.push(hit);
  }
}

/**
 * A USAGE-style question ("who uses / implements / derives from this?"): answered by EVERY healthy
 * project that can see the file, deduped and capped (`capHits`). A broken sibling is reported in
 * `failed`; a broken OWNER is an error (Task 3 policy).
 */
export function usageQuery(
  state: WorkerState,
  req: WorkerRequest,
  ask: (p: ProjectHost, file: string, position: number) => readonly Span[],
  opts: QueryOpts = {},
): UsageRaw {
  let file = normalizePath(String(req.file));
  const { projects: all, failed: initial } = refreshProjects(state);
  const read = readFanout(all, initial);
  const owner = resolveReader(state, all, file, read.discover);
  file = owner.sourceFile(file).fileName;
  const loc = locate(owner, file, req);
  const seeing = read.seeing(healthy(state, all), file);
  const completed: ProjectHost[] = [];
  const hits: RawHit[] = [];
  for (const p of seeing) {
    const batch = read.attempt(p, () => {
      const member = p.sourceFile(file).fileName;
      const local: RawHit[] = [];
      collect(p, ask(p, member, loc.position), member, loc.position, hitFactory(), opts, local);
      return local;
    });
    if (!batch.ok) continue;
    completed.push(p);
    for (const hit of batch.value) hits.push(hit);
  }
  read.assertAnswered(completed.length);
  const failed = read.failed;
  return {
    ...capHits(hits, req.cap as number | undefined, parentDir(state.tsconfigPath)),
    at: loc.at,
    ...(loc.occurrences ? { occurrences: loc.occurrences } : {}),
    projects: completed.map((p) => p.node.path),
    ...(failed.length > 0 ? { failed } : {}),
  };
}

/**
 * A symbol-PROPERTY question ("where is this defined? what type is it?"): answered by ONE project,
 * the owner, or for an unowned library/import-only file the first program containing it (`readerOf`).
 */
export function ownerQuery(
  state: WorkerState,
  req: WorkerRequest,
  ask: (owner: ProjectHost, file: string, position: number) => readonly Span[],
  opts: QueryOpts = {},
): UsageRaw {
  let file = normalizePath(String(req.file));
  const owner = readerOf(state, file);
  file = owner.sourceFile(file).fileName;
  const loc = locate(owner, file, req);
  const mk = hitFactory();
  const hits: RawHit[] = [];
  collect(owner, ask(owner, file, loc.position), file, loc.position, mk, opts, hits);
  return {
    ...capHits(hits, req.cap as number | undefined, parentDir(state.tsconfigPath)),
    at: loc.at,
    ...(loc.occurrences ? { occurrences: loc.occurrences } : {}),
    project: owner.node.path,
  };
}

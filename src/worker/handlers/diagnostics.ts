import { capList } from '../../core/caps.js';
import {
  filterSeverity,
  mergeDiagnostics,
  summarize,
  topFiles,
  SEVERITIES,
  type DiagnosticReport,
  type Severity,
} from '../../core/diagnostics-summary.js';
import { normalizePath, parentDir, pathKey } from '../../core/paths.js';
import { InvalidArgumentError, InvalidTsconfigError, LineOutOfRangeError, NoDiagnosticError } from '../../core/request-errors.js';
import { USAGE_DEFAULT_CAP } from '../../core/results.js';
import { NoOwnerError, ownerMap } from '../../core/ownership.js';
import type { ProjectHost } from '../../compiler/project.js';
import { reportFile, severityOfCategory } from '../../compiler/diagnostic-report.js';
import { diagnosticFixes } from '../../compiler/edits.js';
import { rawDiagnostics } from '../../compiler/diagnostics.js';
import type { TsDiagnostic } from '../../compiler/ts-types.js';
import { LineIndex } from '../../core/position.js';
import {
  assertIsFile,
  assertOwnerHealthy,
  diagnosticCheckpoint,
  workerCancellation,
  readFanout,
  healthy,
  ownerOf,
  refreshProjects,
  resolveIn,
  type Handler,
  type WorkerRequest,
  type WorkerState,
} from '../context.js';

// related-information entries diagnostic_details returns; the rest are counted in `relatedOmitted`
const RELATED_CAP = 5;

type Target = { p: ProjectHost; files: string[] };

// Yields to the event loop after each file: a whole-project pass is long-running and must not
// starve other requests queued to this workspace's worker (same rule as diagnosticsByOwner).
// A listed file the program has no source for (unreadable/absent) cannot be checked: it is
// returned in `skipped`, never counted as clean.
async function reportsFor(
  state: WorkerState,
  targets: Target[],
  read: ReturnType<typeof readFanout>,
): Promise<{ reports: DiagnosticReport[]; checked: Set<string>; skipped: string[]; projects: number }> {
  const reports: DiagnosticReport[] = [];
  const checked = new Set<string>();
  const skipped = new Map<string, string>();
  let projects = 0;
  const pass = targets.map(({ p }) => p.versions);
  state.diagnosticPasses.add(pass);
  try {
    for (const { p, files } of targets) {
      const indexes = new Map<string, LineIndex>();
      const local: DiagnosticReport[] = [];
      const localChecked = new Set<string>();
      const localSkipped = new Map<string, string>();
      try {
        for (const f of files) {
          // Synchronize through the captured host after every yield.
          if (!p.getProgram().getSourceFile(f)) {
            localSkipped.set(pathKey(f), f);
            continue;
          }
          const next = reportFile(p.getLanguageService(), state.ts, f, indexes);
          for (const report of next) local.push(report);
          localChecked.add(pathKey(f));
          await diagnosticCheckpoint();
        }
      } catch (error) {
        workerCancellation.getStore()?.throwIfAborted();
        read.fail(p, error);
        for (const f of files) skipped.set(pathKey(f), f);
        continue;
      }
      projects++;
      for (const report of local) reports.push(report);
      for (const key of localChecked) checked.add(key);
      for (const [key, f] of localSkipped) skipped.set(key, f);
    }
  } finally {
    state.diagnosticPasses.delete(pass);
  }
  read.assertAnswered(projects);
  // Only complete projects participate in deduplication and checked/unchecked accounting.
  return { reports: mergeDiagnostics(reports), checked, projects, skipped: [...skipped].filter(([k]) => !checked.has(k)).map(([, f]) => f) };
}

// project_diagnostics answers each file ONCE, under its OWNER's compiler options (design row 100;
// D1: fanning a per-file question out over projects gives contradictory answers). The owner is the
// one rule every tool uses (core/ownership.ts: a shared file belongs to the first project in graph
// order that lists it), so a diagnostic reported here is found again by diagnostic_details.
function ownerTable(all: ProjectHost[]): Map<string, ProjectHost> {
  return ownerMap(all, (p) => p.node.fileNames);
}

function ownedFiles(owners: Map<string, ProjectHost>, p: ProjectHost): string[] {
  return p.node.fileNames.filter((f) => owners.get(pathKey(f)) === p);
}

function severityOf(req: WorkerRequest): Severity | undefined {
  if (req.severity === undefined) return undefined;
  if (!SEVERITIES.includes(req.severity as Severity)) {
    throw new InvalidArgumentError(`severity must be one of ${SEVERITIES.join(', ')}; got ${JSON.stringify(req.severity)}`);
  }
  return req.severity as Severity;
}

export function characterOffset(index: LineIndex, line: number, character: unknown): number {
  if (!Number.isSafeInteger(line) || line < 1 || line > index.lineCount) throw new LineOutOfRangeError(line, index.lineCount);
  if (typeof character !== 'number' || !Number.isInteger(character) || character < 1) {
    throw new InvalidArgumentError('character must be a 1-based integer');
  }
  const offset = index.lineStart(line) + character - 1;
  if (offset > index.lineEnd(line) || (offset > 0 && index.text.codePointAt(offset - 1)! > 0xffff)) {
    throw new InvalidArgumentError('character must be a UTF-16 boundary on the requested line');
  }
  return offset;
}

export function discoverFixes(state: WorkerState, req: WorkerRequest, exact: boolean) {
  const ts = state.ts;
  const file = normalizePath(String(req.file));
  const code = Number(req.code);
  const line = Number(req.line);
  if (!Number.isInteger(code) || !Number.isInteger(line)) {
    throw new InvalidArgumentError('`line` and `code` must be integers (copy them from a project_diagnostics hit)');
  }
  const owner = exact ? resolveIn(refreshProjects(state).projects, file) : ownerOf(state, file);
  if (exact) assertOwnerHealthy(state, owner);
  const source = owner.sourceFile(file);
  if (exact && pathKey(source.fileName) !== pathKey(file)) {
    throw new InvalidArgumentError('Code fixes require the configured owned Program filename');
  }
  const text = source.text;
  const index = new LineIndex(text);
  if (line < 1 || line > index.lineCount) throw new LineOutOfRangeError(line, index.lineCount);
  const ls = owner.getLanguageService();
  // only diagnostics that START on the line, in source order, so "the first" is deterministic
  // (the file compared by pathKey, never the raw string: the agent's spelling may differ in case)
  const fileKey = pathKey(file);
  const here = rawDiagnostics(ls, source.fileName)
    .filter((d) => d.start !== undefined && d.file !== undefined && pathKey(d.file.fileName) === fileKey && index.positionAt(d.start).line === line)
    .sort((a, b) => a.start! - b.start!);
  let matches = here.filter((d) => d.code === code);
  if (matches.length === 0) throw new NoDiagnosticError(file, line, code, [...new Set(here.map((d) => d.code))]);
  // `text` narrows to the span with exactly that text (no such span is an error, never a guess);
  // without it, several with that code on the line answer the leftmost and report `matches`
  const total = matches.length;
  if (typeof req.text === 'string') {
    matches = matches.filter((d) => text.slice(d.start!, d.start! + (d.length ?? 0)) === req.text);
    if (matches.length === 0) throw new NoDiagnosticError(file, line, code, [], req.text);
  }
  if (exact) {
    const offset = characterOffset(index, line, req.character);
    matches = matches.filter(d => d.start === offset);
    if (matches.length !== 1) throw new InvalidArgumentError('Expected exactly one diagnostic at this character');
  }
  const chosen = matches[0]!;
  const start = chosen.start!;
  const message = ts.flattenDiagnosticMessageText(chosen.messageText, '\n');
  const diagnostic = { ...index.positionAt(start), code, severity: severityOfCategory(ts, chosen.category), message };
  const fixes = diagnosticFixes(ls, state.workspaceId, parentDir(state.tsconfigPath), owner.node.path, source, {
    start, length: chosen.length ?? 0, code, category: chosen.category, message,
  });
  return { owner, file, chosen, diagnostic, fixes, total };
}

export const DIAGNOSTICS_HANDLERS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  [
    'diagnosticDetails',
    (state, req) => {
      const { file, chosen, diagnostic, fixes, total } = discoverFixes(state, req, false);
      const ts = state.ts;
      const relatedAll = chosen.relatedInformation ?? [];
      const related = relatedAll.slice(0, RELATED_CAP).map((r) => ({
        ...(r.file ? { file: normalizePath(r.file.fileName) } : {}),
        ...(r.file && typeof r.start === 'number' ? { line: new LineIndex(r.file.text).positionAt(r.start).line } : {}),
        message: ts.flattenDiagnosticMessageText(r.messageText, '\n'),
      }));
      return {
        diagnostic,
        fixes: fixes.map(f => f.candidate),
        ...(related.length > 0 ? { related } : {}),
        ...(relatedAll.length > related.length ? { relatedOmitted: relatedAll.length - related.length } : {}),
        ...(total > 1 ? { matches: total } : {}),
        file,
      };
    },
  ],
  [
    'projectDiagnostics',
    async (state, req) => {
      const severity = severityOf(req);
      const { projects: all, failed: initial } = refreshProjects(state);
      const read = readFanout(all, initial);
      const unchecked: string[] = [];
      const owners = ownerTable(all);
      let targets: Target[];
      if (Array.isArray(req.files) && req.files.length > 0) {
        // each file is answered by its OWNER; a file no project owns, or whose owner's tsconfig is
        // broken (that project is reported in `failed`), is listed as unchecked, never called clean.
        // A path that does not exist (or is a directory) fails the request: it is a caller error.
        const byOwner = new Map<ProjectHost, string[]>();
        const seen = new Set<string>();
        for (const raw of req.files) {
          const f = normalizePath(String(raw));
          if (seen.has(pathKey(f))) continue;
          seen.add(pathKey(f));
          const owner = owners.get(pathKey(f));
          if (!owner) assertIsFile(f);
          try {
            if (!owner) throw new NoOwnerError(f, all.map((x) => x.node.path));
            assertOwnerHealthy(state, owner);
            byOwner.set(owner, [...(byOwner.get(owner) ?? []), f]);
          } catch (e) {
            if (!(e instanceof NoOwnerError) && !(e instanceof InvalidTsconfigError)) throw e;
            unchecked.push(f);
          }
        }
        targets = [...byOwner].map(([p, files]) => ({ p, files }));
      } else if (typeof req.project === 'string') {
        const want = pathKey(normalizePath(req.project));
        const p = all.find((x) => pathKey(x.node.path) === want);
        if (!p) {
          throw new InvalidArgumentError(
            `unknown project ${req.project}; loaded projects: ${all.map((x) => x.node.path).join(', ')}`,
          );
        }
        assertOwnerHealthy(state, p);
        targets = [{ p, files: ownedFiles(owners, p) }];
      } else {
        targets = healthy(state, all).map((p) => ({ p, files: ownedFiles(owners, p) })).filter(t => t.files.length > 0);
        // a broken project's files (by its last good config) are owned by it and so checked by no
        // healthy sibling: list them, never let them vanish as if clean
        for (const p of all) if (state.broken?.has(p.node.path)) for (const f of ownedFiles(owners, p)) unchecked.push(f);
      }
      const run = await reportsFor(state, targets, read);
      for (const f of run.skipped) unchecked.push(f);
      const reports = filterSeverity(run.reports, severity);
      const capped = capList(reports, (req.cap as number | undefined) ?? USAGE_DEFAULT_CAP);
      const failed = read.failed;
      return {
        items: capped.items,
        total: capped.total,
        omitted: capped.omitted,
        truncated: capped.truncated,
        summary: summarize(reports),
        ...(unchecked.length > 0 ? { unchecked } : {}),
        ...(failed.length > 0 ? { failed } : {}),
      };
    },
  ],
  [
    'workspaceDiagnostics',
    async (state, req) => {
      const severity = severityOf(req);
      const { projects: all, failed: initial } = refreshProjects(state);
      const read = readFanout(all, initial);
      const targets = healthy(state, all).map((p) => ({ p, files: [...p.node.fileNames] }));
      const run = await reportsFor(state, targets, read);
      const reports = filterSeverity(run.reports, severity);
      const failed = read.failed;
      return {
        summary: summarize(reports),
        topFiles: topFiles(reports),
        filesChecked: run.checked.size,
        filesWithDiagnostics: new Set(reports.map((r) => pathKey(r.file))).size,
        projects: run.projects,
        ...(run.skipped.length > 0 ? { unchecked: run.skipped.length } : {}),
        ...(failed.length > 0 ? { failed } : {}),
      };
    },
  ],
]);

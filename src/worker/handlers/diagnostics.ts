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
import { normalizePath, pathKey } from '../../core/paths.js';
import { InvalidArgumentError, InvalidTsconfigError } from '../../core/request-errors.js';
import { USAGE_DEFAULT_CAP } from '../../core/results.js';
import { NoOwnerError } from '../../core/ownership.js';
import type { ProjectHost } from '../../compiler/project.js';
import { reportFile } from '../../compiler/diagnostic-report.js';
import { LineIndex } from '../../core/position.js';
import {
  assertOwnerHealthy,
  failedOf,
  healthy,
  refreshProjects,
  type Handler,
  type WorkerRequest,
  type WorkerState,
} from '../context.js';

type Target = { p: ProjectHost; files: string[] };

// Yields to the event loop after each file: a whole-project pass is long-running and must not
// starve other requests queued to this workspace's worker (same rule as diagnosticsByOwner).
// A listed file the program has no source for (unreadable/absent) cannot be checked: it is
// returned in `skipped`, never counted as clean.
async function reportsFor(
  state: WorkerState,
  targets: Target[],
): Promise<{ reports: DiagnosticReport[]; checked: Set<string>; skipped: string[] }> {
  const indexes = new Map<string, LineIndex>();
  const lists: DiagnosticReport[][] = [];
  const checked = new Set<string>();
  const skipped = new Map<string, string>();
  for (const { p, files } of targets) {
    const ls = p.getLanguageService();
    const program = p.getProgram();
    for (const f of files) {
      if (!program.getSourceFile(f)) {
        skipped.set(pathKey(f), f);
        continue;
      }
      checked.add(pathKey(f));
      lists.push(reportFile(ls, state.ts, f, indexes));
      await new Promise<void>((r) => setImmediate(r));
    }
  }
  // a file another project did check is not skipped overall
  return { reports: mergeDiagnostics(...lists), checked, skipped: [...skipped].filter(([k]) => !checked.has(k)).map(([, f]) => f) };
}

// project_diagnostics answers each file ONCE, under its OWNER's compiler options (design row 100;
// D1: fanning a per-file question out over projects gives contradictory answers). A file listed by
// several projects (tsconfig.json + tsconfig.test.json) is owned by the FIRST project in workspace
// graph order that lists it, so the answer is deterministic; ownerTable is that rule, and it never
// throws on a shared file (unlike ownerOf, which asks the caller for an explicit project).
function ownerTable(all: ProjectHost[]): Map<string, ProjectHost> {
  const owners = new Map<string, ProjectHost>();
  for (const p of all) {
    for (const f of p.node.fileNames) {
      const k = pathKey(f);
      if (!owners.has(k)) owners.set(k, p);
    }
  }
  return owners;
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

export const DIAGNOSTICS_HANDLERS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  [
    'projectDiagnostics',
    async (state, req) => {
      const severity = severityOf(req);
      const { projects: all } = refreshProjects(state);
      const unchecked: string[] = [];
      const owners = ownerTable(all);
      let targets: Target[];
      if (Array.isArray(req.files) && req.files.length > 0) {
        // each file is answered by its OWNER; a file no project owns, or whose owner's tsconfig is
        // broken (that project is reported in `failed`), is listed as unchecked, never called clean
        const byOwner = new Map<ProjectHost, string[]>();
        const seen = new Set<string>();
        for (const raw of req.files) {
          const f = normalizePath(String(raw));
          if (seen.has(pathKey(f))) continue;
          seen.add(pathKey(f));
          const owner = owners.get(pathKey(f));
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
        targets = healthy(state, all).map((p) => ({ p, files: ownedFiles(owners, p) }));
      }
      const run = await reportsFor(state, targets);
      unchecked.push(...run.skipped);
      const reports = filterSeverity(run.reports, severity);
      const capped = capList(reports, (req.cap as number | undefined) ?? USAGE_DEFAULT_CAP);
      const failed = failedOf(state);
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
      const { projects: all } = refreshProjects(state);
      const targets = healthy(state, all).map((p) => ({ p, files: p.node.fileNames }));
      const run = await reportsFor(state, targets);
      const reports = filterSeverity(run.reports, severity);
      const failed = failedOf(state);
      return {
        summary: summarize(reports),
        topFiles: topFiles(reports),
        filesChecked: run.checked.size,
        filesWithDiagnostics: new Set(reports.map((r) => pathKey(r.file))).size,
        projects: targets.length,
        ...(run.skipped.length > 0 ? { unchecked: run.skipped.length } : {}),
        ...(failed.length > 0 ? { failed } : {}),
      };
    },
  ],
]);

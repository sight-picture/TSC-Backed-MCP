import { discoverFixes } from './diagnostics.js';
import { capList } from '../../core/caps.js';
import { USAGE_DEFAULT_CAP } from '../../core/results.js';
import { importFixes, buildFileTextPreview, buildImportCleanupPreview, buildRenamePreview, type RenameLanguageService } from '../../compiler/edits.js';
import { physicalSourceLookup, projectsSeeing, type ProjectHost } from '../../compiler/project.js';
import type { Diagnostic, EditPreview } from '../../core/types.js';
import type { TsRenameLocation } from '../../compiler/ts-types.js';
import { InvalidArgumentError } from '../../core/request-errors.js';
import { normalizePath, pathKey } from '../../core/paths.js';
import {
  assertOwnerHealthy,
  diagnosticsByOwner,
  healthy,
  isPositiveSequence,
  locate,
  pinEdit,
  refreshProjects,
  resolveIn,
  type Handler,
  type WorkerState,
} from '../context.js';

// One physical file has one output member, even when a Program stores multiple aliases.
// Use this same selection for location names and snapshot text.
function renameSource(sources: Map<ProjectHost, ReturnType<typeof physicalSourceLookup>>, file: string) {
  for (const lookup of sources.values()) {
    const source = lookup(file)[0];
    if (source) return source;
  }
  return undefined;
}

// Combines every project that can SEE `file` into one findRenameLocations result, while gating
// renameability (getRenameInfo/canRename) by the OWNER only — renameability is a property of the
// identifier, not of which project asked. Presented as a single language-service-shaped object so
// buildRenamePreview's existing merge logic (compiler/edits.ts) needs no change.
function mergedRenameLs(owner: ProjectHost, sources: Map<ProjectHost, ReturnType<typeof physicalSourceLookup>>): RenameLanguageService {
  const ownerLs = owner.getLanguageService();
  return {
    getRenameInfo: (file, position, options) => ownerLs.getRenameInfo(owner.sourceFile(file).fileName, position, options),
    findRenameLocations: (file, position, findInStrings, findInComments, options) => {
      const merged: TsRenameLocation[] = [];
      for (const [p, lookup] of sources) {
        for (const member of lookup(file)) {
          const locs = p.getLanguageService().findRenameLocations(member.fileName, position, findInStrings, findInComments, options);
          for (const loc of locs ?? []) {
            merged.push({ ...loc, fileName: renameSource(sources, loc.fileName)?.fileName ?? loc.fileName });
          }
        }
      }
      return merged;
    },
  };
}

/** Start the builder in the current request scope and pin only a completed preview. */
export async function previewAndPin(
  state: WorkerState,
  projects: ProjectHost[],
  previewSequence: number,
  build: (workspaceId: string, diagnosticsOf: (files: string[]) => Promise<Diagnostic[]>) => Promise<EditPreview>,
): Promise<EditPreview> {
  const preview = await build(state.workspaceId, async (files) => (await diagnosticsByOwner(state, files)).diagnostics);
  pinEdit(state, preview.editId, previewSequence, projects);
  return preview;
}

async function importCleanupPreview(state: WorkerState, req: Parameters<Handler>[1], mode: 'All' | 'RemoveUnused'): Promise<EditPreview> {
  if (!isPositiveSequence(req.previewSequence)) {
    throw new InvalidArgumentError('Import cleanup requires a positive safe integer previewSequence');
  }
  const file = normalizePath(String(req.file));
  const { projects } = refreshProjects(state);
  const owner = resolveIn(projects, file);
  assertOwnerHealthy(state, owner);
  const source = owner.sourceFile(file);
  if (pathKey(source.fileName) !== pathKey(file)) {
    throw new InvalidArgumentError('Import cleanup requires the configured owned Program filename: ' + file);
  }
  return previewAndPin(state, [owner], req.previewSequence, (workspaceId, diagnosticsOf) =>
    buildImportCleanupPreview(owner.getLanguageService(), workspaceId, source, mode, diagnosticsOf),
  );
}

async function codeFixPreview(state: WorkerState, req: Parameters<Handler>[1]) {
  if (!isPositiveSequence(req.previewSequence)) {
    throw new InvalidArgumentError('Code fix requires a positive safe integer previewSequence');
  }
  const { actionId, fixName } = req;
  const addImport = req.kind === 'addImportPreview';
  if (!addImport && (actionId === undefined) !== (fixName === undefined)) {
    throw new InvalidArgumentError('Provide both fixName and actionId or omit both to discover fixes');
  }
  const { owner, fixes: all } = discoverFixes(state, req, true);
  const fixes = addImport ? importFixes(state.ts, all) : all;
  if (actionId === undefined) {
    const { items, total, omitted, truncated } = capList(fixes, (req.cap as number | undefined) ?? USAGE_DEFAULT_CAP);
    return { fixes: items.map(f => f.candidate), total, omitted, truncated };
  }
  const matches = fixes.filter(({ candidate }) => candidate.actionId === actionId && (addImport || candidate.fixName === fixName));
  if (matches.length !== 1) throw new InvalidArgumentError('Unknown, stale or ambiguous code fix. Discover fixes again.');
  const { action, snapshots, candidate } = matches[0]!;
  if (candidate.unsupportedReason) throw new InvalidArgumentError(candidate.unsupportedReason);
  return previewAndPin(state, [owner], req.previewSequence, (workspaceId, diagnosticsOf) =>
    buildFileTextPreview(workspaceId, action, file => snapshots.get(file), diagnosticsOf),
  );
}

export const EDITS_HANDLERS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  ['addImportPreview', codeFixPreview],
  ['codeFixPreview', codeFixPreview],
  ['organizeImportsPreview', (state, req) => importCleanupPreview(state, req, 'All')],
  ['removeUnusedImportsPreview', (state, req) => importCleanupPreview(state, req, 'RemoveUnused')],
  [
    'renamePreview',
    async (state, req) => {
      const file = normalizePath(String(req.file));
      const { projects: all } = refreshProjects(state);
      const owner = resolveIn(all, file); // owner first: locate takes its text from it
      assertOwnerHealthy(state, owner);
      const loc = locate(owner, file, req);
      if (!isPositiveSequence(req.previewSequence)) {
        throw new InvalidArgumentError('renamePreview requires a positive safe integer previewSequence');
      }
      const seeing = projectsSeeing(healthy(state, all), file);
      // Spans, canonical names and snapshot text are all resolved before diagnostics yields.
      const programs = new Map([...new Set(seeing.map(p => p.getProgram()))].map(p => [p, physicalSourceLookup(p)]));
      const sources = new Map(seeing.map(p => [p, programs.get(p.getProgram())!]));
      return previewAndPin(state, [owner, ...seeing], req.previewSequence, (workspaceId, diagnosticsOf) =>
        buildRenamePreview(
          mergedRenameLs(owner, sources),
          workspaceId,
          file,
          loc.position,
          req.newName as string,
          (p) => renameSource(sources, p)?.text,
          diagnosticsOf,
        ),
      );
    },
  ],
]);

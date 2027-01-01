import { LineIndex } from '../../core/position.js';
import { characterOffset, discoverFixes } from './diagnostics.js';
import { capList } from '../../core/caps.js';
import { USAGE_DEFAULT_CAP } from '../../core/results.js';
import { buildFormatPreview, type FormatPreferences, refactorActions, combinedFix, importFixes, buildFileTextPreview, buildImportCleanupPreview, buildRenamePreview, type RenameLanguageService } from '../../compiler/edits.js';
import { physicalSourceLookup, projectsSeeing, type ProjectHost } from '../../compiler/project.js';
import type { Diagnostic, EditPreview } from '../../core/types.js';
import type { TsRenameLocation } from '../../compiler/ts-types.js';
import { InvalidArgumentError } from '../../core/request-errors.js';
import { normalizePath, parentDir, pathKey } from '../../core/paths.js';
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

function ownedSource(state: WorkerState, req: Parameters<Handler>[1], label: string) {
  const file = normalizePath(String(req.file));
  const { projects } = refreshProjects(state);
  const owner = resolveIn(projects, file);
  assertOwnerHealthy(state, owner);
  const source = owner.sourceFile(file);
  if (pathKey(source.fileName) !== pathKey(file)) {
    throw new InvalidArgumentError(label + ' requires the configured owned Program filename: ' + file);
  }
  return { owner, source };
}

async function importCleanupPreview(state: WorkerState, req: Parameters<Handler>[1], mode: 'All' | 'RemoveUnused'): Promise<EditPreview> {
  if (!isPositiveSequence(req.previewSequence)) {
    throw new InvalidArgumentError('Import cleanup requires a positive safe integer previewSequence');
  }
  const { owner, source } = ownedSource(state, req, 'Import cleanup');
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
  const fixAll = req.kind === 'fixAllPreview';
  if (fixAll && (typeof actionId !== 'string' || !actionId || typeof fixName !== 'string' || !fixName)) {
    throw new InvalidArgumentError('Fix all requires both fixName and actionId');
  }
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
  const selected = matches[0]!;
  if (selected.candidate.unsupportedReason) throw new InvalidArgumentError(selected.candidate.unsupportedReason);
  const { action, snapshots } = fixAll
    ? combinedFix(owner.getLanguageService(), parentDir(state.tsconfigPath), selected, all)
    : selected;
  return previewAndPin(state, [owner], req.previewSequence, (workspaceId, diagnosticsOf) =>
    buildFileTextPreview(workspaceId, action, file => snapshots.get(file), diagnosticsOf),
  );
}

function rangeOffsets(text: string, req: Parameters<Handler>[1]) {
  type Point = { line: number; character: number };
  const range = req.range as { start: Point; end: Point } | undefined;
  if (!range?.start || !range.end || req.line !== undefined || req.text !== undefined || req.occurrence !== undefined) {
    throw new InvalidArgumentError('Provide a start and end range without token fields');
  }
  const index = new LineIndex(text);
  return {
    pos: characterOffset(index, range.start.line, range.start.character),
    end: characterOffset(index, range.end.line, range.end.character),
  };
}

async function formatPreview(state: WorkerState, req: Parameters<Handler>[1]) {
  if (!isPositiveSequence(req.previewSequence)) throw new InvalidArgumentError('Formatting requires a positive previewSequence');
  const { owner, source } = ownedSource(state, req, 'Formatting');
  const range = req.kind === 'formatRangePreview' ? rangeOffsets(source.text, req) : undefined;
  if (range && range.pos >= range.end) throw new InvalidArgumentError('Expected a nonempty ordered range');
  if (!range && req.range !== undefined) throw new InvalidArgumentError('Document formatting takes no range');
  return previewAndPin(state, [owner], req.previewSequence, (workspaceId, diagnosticsOf) =>
    buildFormatPreview(state.ts, owner.getLanguageService(), workspaceId, source, req as FormatPreferences, range, diagnosticsOf),
  );
}

async function refactorPreview(state: WorkerState, req: Parameters<Handler>[1]) {
  if (!isPositiveSequence(req.previewSequence)) {
    throw new InvalidArgumentError('Refactor requires a positive safe integer previewSequence');
  }
  const { owner, source } = ownedSource(state, req, 'Refactor');
  const requiredKind = req.kind === 'extractMethodPreview' ? 'refactor.extract.function' :
    req.kind === 'extractVariablePreview' ? 'refactor.extract.constant' : undefined;
  let at: number | { pos: number; end: number };
  if (req.range === undefined) {
    if (requiredKind || req.line === undefined) throw new InvalidArgumentError('Expected a range or a refactor token');
    at = locate(owner, source.fileName, req).position;
  } else {
    const { pos, end } = rangeOffsets(source.text, req);
    if (pos > end || (requiredKind && pos === end)) throw new InvalidArgumentError('Expected ordered endpoints and nonempty extraction');
    at = pos === end ? pos : { pos, end };
  }
  const result = refactorActions(owner.getLanguageService(), state.workspaceId, parentDir(state.tsconfigPath),
    owner.node.path, source, at, req.kind, requiredKind, req.actionId as string | undefined);
  if (result.candidates) {
    const { items, total, omitted, truncated } = capList(result.candidates, (req.cap as number | undefined) ?? USAGE_DEFAULT_CAP);
    return { actions: items, total, omitted, truncated };
  }
  const preview = await previewAndPin(state, [owner], req.previewSequence, (workspaceId, diagnosticsOf) =>
    buildFileTextPreview(workspaceId, result.edit, file => result.snapshots.get(file), diagnosticsOf),
  );
  return result.renameLocation ? { ...preview, renameLocation: result.renameLocation } : preview;
}

export const EDITS_HANDLERS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  ['formatDocumentPreview', formatPreview],
  ['formatRangePreview', formatPreview],
  ['refactorPreview', refactorPreview],
  ['extractMethodPreview', refactorPreview],
  ['extractVariablePreview', refactorPreview],
  ['addImportPreview', codeFixPreview],
  ['codeFixPreview', codeFixPreview],
  ['fixAllPreview', codeFixPreview],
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

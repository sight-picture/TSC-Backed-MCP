import { buildRenamePreview, type RenameLanguageService } from '../../compiler/edits.js';
import { physicalProgramSources, projectsSeeing, type ProjectHost } from '../../compiler/project.js';
import type { TsRenameLocation } from '../../compiler/ts-types.js';
import { normalizePath } from '../../core/paths.js';
import {
  assertOwnerHealthy,
  diagnosticsByOwner,
  healthy,
  locate,
  pinEdit,
  refreshProjects,
  resolveIn,
  type Handler,
} from '../context.js';

// One physical file has one output member, even when a Program stores multiple aliases.
// Use this same selection for location names and snapshot text.
function renameSource(seeing: ProjectHost[], file: string) {
  for (const project of seeing) {
    const source = physicalProgramSources(project.getProgram(), file)[0];
    if (source) return source;
  }
  return undefined;
}

// Combines every project that can SEE `file` into one findRenameLocations result, while gating
// renameability (getRenameInfo/canRename) by the OWNER only — renameability is a property of the
// identifier, not of which project asked. Presented as a single language-service-shaped object so
// buildRenamePreview's existing merge logic (compiler/edits.ts) needs no change.
function mergedRenameLs(owner: ProjectHost, seeing: ProjectHost[]): RenameLanguageService {
  const ownerLs = owner.getLanguageService();
  return {
    getRenameInfo: (file, position, options) => ownerLs.getRenameInfo(owner.sourceFile(file).fileName, position, options),
    findRenameLocations: (file, position, findInStrings, findInComments, options) => {
      const merged: TsRenameLocation[] = [];
      for (const p of seeing) {
        for (const member of physicalProgramSources(p.getProgram(), file)) {
          const locs = p.getLanguageService().findRenameLocations(member.fileName, position, findInStrings, findInComments, options);
          if (locs) merged.push(...locs.map(loc => ({ ...loc, fileName: renameSource(seeing, loc.fileName)?.fileName ?? loc.fileName })));
        }
      }
      return merged;
    },
  };
}

export const EDITS_HANDLERS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  [
    'renamePreview',
    async (state, req) => {
      const file = normalizePath(String(req.file));
      const { projects: all } = refreshProjects(state);
      const owner = resolveIn(all, file); // owner first: locate takes its text from it
      assertOwnerHealthy(state, owner);
      const loc = locate(owner, file, req);
      const seeing = projectsSeeing(healthy(state, all), file);
      const preview = await buildRenamePreview(
        mergedRenameLs(owner, seeing),
        state.ts,
        state.workspaceId,
        file,
        loc.position,
        req.newName as string,
        // The program snapshot the rename spans index (same read as context.ts sourceOf), not a
        // fresh disk read; every `seeing` program was synced by projectsSeeing in this request.
        // `undefined` when no project holds the file -> buildRenamePreview throws SourceUnreadable.
        (p) => renameSource(seeing, p)?.text,
        async (files) => (await diagnosticsByOwner(state, files)).diagnostics,
      );
      // Pin before replying, so no request boundary can evict these projects while the caller
      // holds the editId. The host unpins it (retainEdits) once it is applied, refused or dropped.
      pinEdit(state, preview.editId, [owner, ...seeing]);
      return preview;
    },
  ],
]);

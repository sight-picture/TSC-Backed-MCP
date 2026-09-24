import { buildRenamePreview, type RenameLanguageService, type RenameLocation } from '../../compiler/edits.js';
import { projectsSeeing, type ProjectHost } from '../../compiler/project.js';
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

// Combines every project that can SEE `file` into one findRenameLocations result, while gating
// renameability (getRenameInfo/canRename) by the OWNER only — renameability is a property of the
// identifier, not of which project asked. Presented as a single language-service-shaped object so
// buildRenamePreview's existing merge logic (compiler/edits.ts) needs no change.
function mergedRenameLs(owner: ProjectHost, seeing: ProjectHost[]): RenameLanguageService {
  const ownerLs = owner.getLanguageService();
  return {
    getRenameInfo: (file: string, position: number, options: unknown) => ownerLs.getRenameInfo(file, position, options),
    findRenameLocations: (
      file: string,
      position: number,
      findInStrings: boolean,
      findInComments: boolean,
      options: unknown,
    ) => {
      const merged: RenameLocation[] = [];
      for (const p of seeing) {
        const locs = p.getLanguageService().findRenameLocations(file, position, findInStrings, findInComments, options);
        if (locs) merged.push(...locs);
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
        (p) => {
          for (const project of seeing) {
            const sf = project.getProgram().getSourceFile(p) as { text: string } | undefined;
            if (sf !== undefined) return sf.text;
          }
          return undefined;
        },
        async (files) => (await diagnosticsByOwner(state, files)).diagnostics,
      );
      // Pin before replying, so no request boundary can evict these projects while the caller
      // holds the editId. The host unpins it (retainEdits) once it is applied, refused or dropped.
      pinEdit(state, preview.editId, [owner, ...seeing]);
      return preview;
    },
  ],
]);

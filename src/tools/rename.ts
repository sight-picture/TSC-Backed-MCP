import { z } from 'zod';
import type { EditPreview } from '../core/types.js';
import { commitEdit, stagePreview, type ApplyDeps, type ApplyResult } from '../host/apply.js';
import type { ToolDescriptor } from './types.js';

export type RenameArgs = { file: string; position: number; newName: string };

export async function renamePreview(deps: ApplyDeps, args: RenameArgs): Promise<EditPreview> {
  const preview = await deps.supervisor.request<EditPreview>(deps.workspaceId, { kind: 'renamePreview', ...args });
  return stagePreview(deps, preview);
}

export function renameApply(deps: ApplyDeps, editId: string): Promise<ApplyResult> {
  return commitEdit(deps, editId);
}

export const renamePreviewTool = {
  name: 'rename_preview',
  readOnly: true,
  description:
    'Compute a rename without writing. Returns an editId, the per-file changes, a unified diff and the files that will be guarded. Apply it with rename_apply.',
  workerKind: 'renamePreview',
  inputSchema: {
    workspaceId: z.string().optional().describe('Omit only when exactly one workspace is loaded.'),
    file: z.string().describe('Absolute path of a source file owned by a loaded project.'),
    position: z.number().int().min(0).describe('Character offset of the identifier to rename.'),
    newName: z.string().describe('The new identifier.'),
  },
  run: (rt, args: { workspaceId?: string } & RenameArgs) => rt.renamePreview(args),
} satisfies ToolDescriptor & { workerKind: string };

// `_apply` and `revert_*` are the only tools allowed to declare readOnly: false.
export const renameApplyTool = {
  name: 'rename_apply',
  readOnly: false,
  description:
    'Apply a previewed rename by editId: exactly the previewed edits, or a clean refusal if any guarded file changed since the preview. A failed write restores every file and reports failure.',
  inputSchema: {
    workspaceId: z.string().describe('Required: mutating tools never guess the workspace.'),
    editId: z.string(),
  },
  run: (rt, args: { workspaceId?: string; editId: string }) => rt.renameApply(args),
} satisfies ToolDescriptor;

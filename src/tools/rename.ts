import type { EditPreview } from '../core/types.js';
import { commitEdit, stagePreview, type ApplyDeps, type ApplyResult } from '../host/apply.js';

export const renamePreviewTool = { name: 'rename_preview', readOnly: true, workerKind: 'renamePreview' } as const;
// `_apply` and `revert_*` are the only tools allowed to declare readOnly: false.
export const renameApplyTool = { name: 'rename_apply', readOnly: false } as const;

export type RenameArgs = { file: string; position: number; newName: string };

export async function renamePreview(deps: ApplyDeps, args: RenameArgs): Promise<EditPreview> {
  const preview = await deps.supervisor.request<EditPreview>(deps.workspaceId, { kind: 'renamePreview', ...args });
  return stagePreview(deps, preview);
}

export function renameApply(deps: ApplyDeps, editId: string): Promise<ApplyResult> {
  return commitEdit(deps, editId);
}

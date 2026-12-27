import { z } from 'zod';
import type { ToolDescriptor } from './types.js';
import { workspaceIdField, writerWorkspaceIdField, previewBounds } from './schema.js';
import { summarizeProducedPreview } from './rename.js';
import { writerResult } from './shape.js';

type PreviewArgs = { workspaceId?: string; file: string; cap?: number; diffLimit?: number };
type ApplyArgs = { workspaceId?: string; editId: string };
const previewFields = {
  workspaceId: workspaceIdField,
  file: z.string().describe('Relative/absolute path to one tsconfig-listed file inside the workspace root.'),
  ...previewBounds,
};

export const organizeImportsPreviewTool = {
  name: 'organize_imports_preview',
  readOnly: true,
  description: 'Preview compiler import organization (All) for one owned file: remove unused imports and sort/combine imports and re-exports. Returns a bounded summary; the complete edit stays staged. Bytes outside compiler edits stay unchanged. No-effect actions refuse without staging. Apply with organize_imports_apply or apply_with_verify.',
  workerKind: 'organizeImportsPreview',
  inputSchema: previewFields,
  run: async (rt, { cap, diffLimit, ...args }: PreviewArgs) =>
    summarizeProducedPreview(rt, await rt.organizeImportsPreview(args), { cap, diffLimit }),
} satisfies ToolDescriptor & { workerKind: string };

export const removeUnusedImportsPreviewTool = {
  name: 'remove_unused_imports_preview',
  readOnly: true,
  description: 'Preview compiler unused-import removal (RemoveUnused) for one owned file, preserving surviving import order. Returns a bounded summary; the complete edit stays staged. Bytes outside compiler edits stay unchanged. No-effect actions refuse without staging. Apply with remove_unused_imports_apply or apply_with_verify.',
  workerKind: 'removeUnusedImportsPreview',
  inputSchema: previewFields,
  run: async (rt, { cap, diffLimit, ...args }: PreviewArgs) =>
    summarizeProducedPreview(rt, await rt.removeUnusedImportsPreview(args), { cap, diffLimit }),
} satisfies ToolDescriptor & { workerKind: string };

export const organizeImportsApplyTool = {
  name: 'organize_imports_apply',
  readOnly: false,
  description: 'Apply exactly the organize_imports_preview edit by editId. Refuses a different producing operation before consuming its ID, or changed file bytes before writing. Failed writes restore files. Returns sequence, workspace-relative files, diagnosticsDelta and warnings; revert tools undo by sequence.',
  inputSchema: { workspaceId: writerWorkspaceIdField, editId: z.string().describe('From organize_imports_preview.') },
  run: async (rt, args: ApplyArgs) => writerResult(await rt.organizeImportsApply(args), rt.registry.resolve(args.workspaceId, { mutating: false }).rootDir),
} satisfies ToolDescriptor;

export const removeUnusedImportsApplyTool = {
  name: 'remove_unused_imports_apply',
  readOnly: false,
  description: 'Apply exactly the remove_unused_imports_preview edit by editId. Refuses a different producing operation before consuming its ID, or changed file bytes before writing. Failed writes restore files. Returns sequence, workspace-relative files, diagnosticsDelta and warnings; revert tools undo by sequence.',
  inputSchema: { workspaceId: writerWorkspaceIdField, editId: z.string().describe('From remove_unused_imports_preview.') },
  run: async (rt, args: ApplyArgs) => writerResult(await rt.removeUnusedImportsApply(args), rt.registry.resolve(args.workspaceId, { mutating: false }).rootDir),
} satisfies ToolDescriptor;

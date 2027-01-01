import { z } from 'zod';
import type { RefactorArgs, RefactorOperation, Runtime } from '../host/runtime.js';
import { positionFields, previewBounds, workspaceIdField, writerWorkspaceIdField } from './schema.js';
import { summarizeProducedPreview } from './rename.js';
import { relativizer, writerResult } from './shape.js';
import type { ToolDescriptor } from './types.js';

const point = z.strictObject({ line: z.number().int().positive(), character: z.number().int().positive() });
export const rangeField = z.strictObject({ start: point, end: point }).describe('1-based line and UTF-16 character, excluding BOM. Exclusive end.');
const extraction = {
  workspaceId: workspaceIdField,
  file: z.string().min(1).describe('Owned file, relative or absolute.'),
  range: rangeField,
  actionId: z.string().min(1).optional().describe('From this preview’s discovery.'),
  cap: previewBounds.cap.describe('Maximum actions (default 100) or preview files shown (default 50).'),
  diffLimit: previewBounds.diffLimit,
};
const tokenOrRange = {
  ...extraction,
  range: extraction.range.optional().describe('Instead of token. 1-based line and UTF-16 character excluding BOM, exclusive end.'),
  line: positionFields.line.optional().describe('1-based token line.'),
  text: positionFields.text.optional().describe('Whole identifier on that line.'),
  occurrence: positionFields.occurrence,
};

function preview(operation: RefactorOperation) {
  return async (rt: Runtime, { diffLimit, ...args }: RefactorArgs & { diffLimit?: number }) => {
    const result = await rt.refactorPreview(operation, args);
    if ('actions' in result) return result;
    const summary = summarizeProducedPreview(rt, result, { cap: args.cap, diffLimit });
    if (!result.renameLocation) return summary;
    const rel = relativizer(rt.registry.resolve(result.workspaceId, { mutating: false }).rootDir);
    return { ...summary, renameLocation: { ...result.renameLocation, file: rel(result.renameLocation.file).path } };
  };
}

function apply(operation: RefactorOperation) {
  return async (rt: Runtime, args: { workspaceId: string; editId: string }) =>
    writerResult(await rt.refactorApply(operation, args), rt.registry.resolve(args.workspaceId, { mutating: false }).rootDir);
}

export const refactorPreviewTool = {
  name: 'refactor_preview',
  readOnly: true,
  description: 'Discover compiler refactor/action pairs at a token (line and text) or range. Inspect actions for description and unsupportedReason. Repeat with one actionId to preview the full action. Returns summary, editId and optional post-edit renameLocation.',
  workerKind: 'refactorPreview',
  inputSchema: tokenOrRange,
  run: preview('refactor'),
} satisfies ToolDescriptor & { workerKind: string };

export const refactorApplyTool = {
  name: 'refactor_apply',
  readOnly: false,
  description: 'Apply the exact refactor_preview edit. Returns sequence, files, diagnosticsDelta and warnings.',
  inputSchema: { workspaceId: writerWorkspaceIdField, editId: z.string().describe('From refactor_preview.') },
  run: apply('refactor'),
} satisfies ToolDescriptor;

export const extractMethodPreviewTool = {
  name: 'extract_method_preview',
  readOnly: true,
  description: 'Discover function or method extraction scopes for a nonempty range. Inspect actions for description and unsupportedReason. Repeat with one actionId to preview the full action. Returns summary, editId and optional post-edit renameLocation.',
  workerKind: 'extractMethodPreview',
  inputSchema: extraction,
  run: preview('extract_method'),
} satisfies ToolDescriptor & { workerKind: string };

export const extractMethodApplyTool = {
  name: 'extract_method_apply',
  readOnly: false,
  description: 'Apply the exact extract_method_preview edit. Returns sequence, files, diagnosticsDelta and warnings.',
  inputSchema: { workspaceId: writerWorkspaceIdField, editId: z.string().describe('From extract_method_preview.') },
  run: apply('extract_method'),
} satisfies ToolDescriptor;

export const extractVariablePreviewTool = {
  name: 'extract_variable_preview',
  readOnly: true,
  description: 'Discover constant extraction scopes for a nonempty range. Inspect actions for description and unsupportedReason. Repeat with one actionId to preview the full action. Returns summary, editId and optional post-edit renameLocation.',
  workerKind: 'extractVariablePreview',
  inputSchema: extraction,
  run: preview('extract_variable'),
} satisfies ToolDescriptor & { workerKind: string };

export const extractVariableApplyTool = {
  name: 'extract_variable_apply',
  readOnly: false,
  description: 'Apply the exact extract_variable_preview edit. Returns sequence, files, diagnosticsDelta and warnings.',
  inputSchema: { workspaceId: writerWorkspaceIdField, editId: z.string().describe('From extract_variable_preview.') },
  run: apply('extract_variable'),
} satisfies ToolDescriptor;

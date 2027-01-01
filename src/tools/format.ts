import { z } from 'zod';
import type { FormatArgs, FormatOperation, Runtime } from '../host/runtime.js';
import { rangeField } from './refactor.js';
import { summarizeProducedPreview } from './rename.js';
import { previewBounds, workspaceIdField, writerWorkspaceIdField } from './schema.js';
import { writerResult } from './shape.js';
import type { ToolDescriptor } from './types.js';

const width = z.number().int().min(1).max(16).optional();
const fields = {
  workspaceId: workspaceIdField,
  file: z.string().min(1).describe('Owned file, relative or absolute.'),
  tabSize: width.describe('Tab width (default 4).'),
  indentSize: width.describe('Indent width (default 4).'),
  convertTabsToSpaces: z.boolean().optional().describe('Indent with spaces (default true).'),
  newLineCharacter: z.enum(['\n', '\r\n']).optional().describe('Inserted line breaks (default file style).'),
  ...previewBounds,
};

function preview(operation: FormatOperation) {
  return async (rt: Runtime, { cap, diffLimit, ...args }: FormatArgs & { cap?: number; diffLimit?: number }) =>
    summarizeProducedPreview(rt, await rt.formatPreview(operation, args), { cap, diffLimit });
}

function apply(operation: FormatOperation) {
  return async (rt: Runtime, args: { workspaceId: string; editId: string }) =>
    writerResult(await rt.formatApply(operation, args), rt.registry.resolve(args.workspaceId, { mutating: false }).rootDir);
}

export const formatDocumentPreviewTool = {
  name: 'format_document_preview',
  readOnly: true,
  description: 'Preview TypeScript formatting for one file. Returns a bounded summary and editId for format_document_apply or apply_with_verify.',
  workerKind: 'formatDocumentPreview',
  inputSchema: fields,
  run: preview('format_document'),
} satisfies ToolDescriptor & { workerKind: string };

export const formatDocumentApplyTool = {
  name: 'format_document_apply',
  readOnly: false,
  description: 'Apply the exact format_document_preview edit. Returns sequence, files, diagnosticsDelta and warnings.',
  inputSchema: { workspaceId: writerWorkspaceIdField, editId: z.string().describe('From format_document_preview.') },
  run: apply('format_document'),
} satisfies ToolDescriptor;

export const formatRangePreviewTool = {
  name: 'format_range_preview',
  readOnly: true,
  description: 'Preview TypeScript formatting for a nonempty range. Refuses edits outside it. Returns a bounded summary and editId for format_range_apply or apply_with_verify.',
  workerKind: 'formatRangePreview',
  inputSchema: { ...fields, range: rangeField },
  run: preview('format_range'),
} satisfies ToolDescriptor & { workerKind: string };

export const formatRangeApplyTool = {
  name: 'format_range_apply',
  readOnly: false,
  description: 'Apply the exact format_range_preview edit. Returns sequence, files, diagnosticsDelta and warnings.',
  inputSchema: { workspaceId: writerWorkspaceIdField, editId: z.string().describe('From format_range_preview.') },
  run: apply('format_range'),
} satisfies ToolDescriptor;

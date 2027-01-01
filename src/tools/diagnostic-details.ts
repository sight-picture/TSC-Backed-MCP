import { z } from 'zod';
import { fileField, previewBounds, workspaceIdField, writerWorkspaceIdField } from './schema.js';
import type { AddImportArgs, CodeFixArgs, FixAllArgs } from '../host/runtime.js';
import { summarizeProducedPreview } from './rename.js';
import { diagnosticDetailsResult, writerResult, type RawDiagnosticDetails } from './shape.js';
import type { ToolDescriptor } from './types.js';

const diagnosticFields = {
  workspaceId: workspaceIdField,
  file: fileField,
  line: z.number().int().min(1).describe('1-based line of the diagnostic.'),
  code: z.number().int().describe('Diagnostic code, e.g. 2552.'),
  text: z.string().min(1).optional().describe('Exact text of the diagnostic span, to pick between several diagnostics with the same code on the line.'),
};

export const diagnosticDetailsTool = {
  name: 'diagnostic_details',
  readOnly: true,
  description:
    'Available code fixes for one diagnostic: pass `file`, `line` and `code` as project_diagnostics reported them. Returns the diagnostic, {fixName, actionId, fixId?, description, unsupportedReason?} per fix (empty when none) and related information. Several same-code diagnostics on the line: leftmost unless `text` picks one; `matches` counts them. NoDiagnostic lists the codes on that line.',
  workerKind: 'diagnosticDetails',
  inputSchema: diagnosticFields,
  run: async (rt, args: { workspaceId?: string; file: string; line: number; code: number; text?: string }) => {
    const { result, rootDir } = await rt.query<RawDiagnosticDetails>('diagnosticDetails', args);
    return diagnosticDetailsResult(result, rootDir);
  },
} satisfies ToolDescriptor & { workerKind: string };

const fixName = z.string().min(1).describe('Exact fixName from the selected candidate.');
const actionId = z.string().min(1).describe('Opaque ID from the same candidate.');

const previewFields = {
  ...diagnosticFields,
  character: z.number().int().min(1).describe('1-based UTF-16 character of the diagnostic start, excluding BOM.'),
  actionId: actionId.optional().describe(actionId.description!),
  cap: previewBounds.cap.describe('Maximum candidates (default 100) or staged files shown (default 50).'),
  diffLimit: previewBounds.diffLimit,
};

export const codeFixPreviewTool = {
  name: 'code_fix_preview',
  readOnly: true,
  description: 'Discover fixes for an exact diagnostic start in an owned file, or pass both fixName and actionId from discovery or diagnostic_details to stage one current text fix. Discovery returns fixes, total, omitted and truncated. Selected previews return a bounded summary and editId for code_fix_apply or apply_with_verify. Stale, ambiguous or unsupported actions refuse.',
  workerKind: 'codeFixPreview',
  inputSchema: {
    ...previewFields,
    fixName: fixName.optional().describe(fixName.description!),
  },
  run: async (rt, { diffLimit, ...args }: CodeFixArgs & { diffLimit?: number }) => {
    const result = await rt.codeFixPreview(args);
    return 'fixes' in result ? result : summarizeProducedPreview(rt, result, { cap: args.cap, diffLimit });
  },
} satisfies ToolDescriptor & { workerKind: string };

export const codeFixApplyTool = {
  name: 'code_fix_apply',
  readOnly: false,
  description: 'Apply the exact code_fix_preview edit. Refuses a mismatched operation or changed target. Returns sequence, files, diagnosticsDelta and warnings. Revert by sequence to undo.',
  inputSchema: { workspaceId: writerWorkspaceIdField, editId: z.string().describe('From code_fix_preview.') },
  run: async (rt, args: { workspaceId: string; editId: string }) =>
    writerResult(await rt.codeFixApply(args), rt.registry.resolve(args.workspaceId, { mutating: false }).rootDir),
} satisfies ToolDescriptor;

export const fixAllPreviewTool = {
  name: 'fix_all_preview',
  readOnly: true,
  description: 'Preview the file-wide TypeScript fix for an exact diagnostic start. Pass fixName and actionId from code_fix_preview or diagnostic_details. Requires a unique compiler fixId. Refuses stale, unsupported or cross-file actions. Returns a bounded summary and editId for fix_all_apply or apply_with_verify.',
  workerKind: 'fixAllPreview',
  inputSchema: { ...previewFields, ...previewBounds, fixName, actionId },
  run: async (rt, { diffLimit, ...args }: FixAllArgs & { diffLimit?: number }) =>
    summarizeProducedPreview(rt, await rt.fixAllPreview(args), { cap: args.cap, diffLimit }),
} satisfies ToolDescriptor & { workerKind: string };

export const fixAllApplyTool = {
  name: 'fix_all_apply',
  readOnly: false,
  description: 'Apply the exact fix_all_preview edit. Refuses a mismatched operation or changed target. Returns sequence, files, diagnosticsDelta and warnings.',
  inputSchema: { workspaceId: writerWorkspaceIdField, editId: z.string().describe('From fix_all_preview.') },
  run: async (rt, args: { workspaceId: string; editId: string }) =>
    writerResult(await rt.fixAllApply(args), rt.registry.resolve(args.workspaceId, { mutating: false }).rootDir),
} satisfies ToolDescriptor;

export const addImportPreviewTool = {
  name: 'add_import_preview',
  readOnly: true,
  description: 'Discover imports for an unresolved name at the exact diagnostic start in an owned file. Inspect fixes for moduleSpecifier, importedName, localName, importForm, typeOnly and unsupportedReason. Repeat with one actionId to stage that compiler edit. Returns a bounded summary and editId for add_import_apply or apply_with_verify.',
  workerKind: 'addImportPreview',
  inputSchema: previewFields,
  run: async (rt, { diffLimit, ...args }: AddImportArgs & { diffLimit?: number }) => {
    const result = await rt.addImportPreview(args);
    return 'fixes' in result ? result : summarizeProducedPreview(rt, result, { cap: args.cap, diffLimit });
  },
} satisfies ToolDescriptor & { workerKind: string };

export const addImportApplyTool = {
  name: 'add_import_apply',
  readOnly: false,
  description: 'Apply the exact add_import_preview edit. Refuses a mismatched operation or changed target. Returns sequence, files, diagnosticsDelta and warnings.',
  inputSchema: { workspaceId: writerWorkspaceIdField, editId: z.string().describe('From add_import_preview.') },
  run: async (rt, args: { workspaceId: string; editId: string }) =>
    writerResult(await rt.addImportApply(args), rt.registry.resolve(args.workspaceId, { mutating: false }).rootDir),
} satisfies ToolDescriptor;

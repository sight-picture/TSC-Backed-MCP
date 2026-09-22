import { z } from 'zod';
import { capList } from '../core/caps.js';
import type { EditPreview } from '../core/types.js';
import type { ToolDescriptor } from './types.js';

export type RenameArgs = { file: string; position: number; newName: string };

const DEFAULT_FILE_CAP = 50;
const DEFAULT_DIFF_LIMIT = 20_000;

export type RenamePreviewSummary = {
  editId: string;
  workspaceId: string;
  totalFiles: number;
  totalLocations: number;
  files: { fileName: string; changes: number }[];
  truncated: boolean;
  diff: string;
  diffTruncated: boolean;
  diffBytes: number;
  diagnosticsBeforeCount: number;
};

/**
 * The bounded view of a staged preview that the TOOL returns. The full edit (every span, every
 * precondition) stays staged server-side under `editId`: capping this summary never changes what
 * rename_apply writes.
 */
export function summarizePreview(
  p: EditPreview,
  opts: { cap?: number; diffLimit?: number } = {},
): RenamePreviewSummary {
  const limit = opts.diffLimit ?? DEFAULT_DIFF_LIMIT;
  if (!Number.isInteger(limit) || limit < 0) throw new Error('diffLimit must be a non-negative integer');
  const perFile = p.fileChanges.map((fc) => ({ fileName: fc.fileName, changes: fc.textChanges.length }));
  const capped = capList(perFile, opts.cap ?? DEFAULT_FILE_CAP);
  return {
    editId: p.editId,
    workspaceId: p.workspaceId,
    totalFiles: capped.total,
    totalLocations: perFile.reduce((n, f) => n + f.changes, 0),
    files: capped.items,
    truncated: capped.truncated,
    diff: p.diff.length > limit ? p.diff.slice(0, limit) : p.diff,
    diffTruncated: p.diff.length > limit,
    diffBytes: Buffer.byteLength(p.diff),
    diagnosticsBeforeCount: p.diagnosticsBefore.length,
  };
}

export const renamePreviewTool = {
  name: 'rename_preview',
  readOnly: true,
  description:
    'Compute a rename without writing. Returns an editId plus a SUMMARY: true file/location totals, the first files (cap, default 50), the start of the unified diff (diffLimit chars, default 20000) and the count of pre-existing diagnostics. The complete edit stays staged server-side: rename_apply applies every file regardless of the caps.',
  workerKind: 'renamePreview',
  inputSchema: {
    workspaceId: z.string().optional().describe('Omit only when exactly one workspace is loaded.'),
    file: z.string().describe('Absolute path of a source file owned by a loaded project.'),
    position: z.number().int().min(0).describe('Character offset of the identifier to rename.'),
    newName: z.string().describe('The new identifier.'),
    cap: z.number().int().min(1).optional().describe('Maximum files listed in the summary (default 50). Does not limit what apply writes.'),
    diffLimit: z.number().int().min(0).optional().describe('Maximum diff characters returned (default 20000). Does not limit what apply writes.'),
  },
  run: async (rt, args: { workspaceId?: string; cap?: number; diffLimit?: number } & RenameArgs) => {
    const { cap, diffLimit, ...rename } = args;
    return summarizePreview(await rt.renamePreview(rename), { cap, diffLimit });
  },
} satisfies ToolDescriptor & { workerKind: string };

// `_apply`, `apply_*` and `revert_*` are the only tools allowed to declare readOnly: false.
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

export const applyWithVerifyTool = {
  name: 'apply_with_verify',
  readOnly: false,
  description:
    'Apply a previewed rename by editId, then verify it: if the edit introduces a new diagnostic (compared against the preview), it is automatically reverted and reported as a no-op (reverted: true, with addedDiagnostics) instead of left applied. A clean rename stays applied (reverted: false). When the after-diagnostics could not be computed, verification is skipped and the edit stays applied (reverted: false, with a warning) — no delta beats a wrong one.',
  inputSchema: {
    workspaceId: z.string().describe('Required: mutating tools never guess the workspace.'),
    editId: z.string(),
  },
  run: (rt, args: { workspaceId?: string; editId: string }) => rt.renameApplyWithVerify(args),
} satisfies ToolDescriptor;

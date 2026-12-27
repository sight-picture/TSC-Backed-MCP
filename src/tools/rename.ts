import { z } from 'zod';
import { MAX_CAP, MAX_DIFF_LIMIT, capList } from '../core/caps.js';
import { InvalidArgumentError } from '../core/request-errors.js';
import type { Relativizer } from '../core/results.js';
import { cutUnits } from '../core/text.js';
import type { Runtime } from '../host/runtime.js';
import type { EditPreview } from '../core/types.js';
import { editIdField, renameEditIdField, previewBounds, positionFields, workspaceIdField, writerWorkspaceIdField } from './schema.js';
import { relativizer, writerResult } from './shape.js';
import type { ToolDescriptor } from './types.js';

export type RenameArgs = { file: string; line: number; text: string; occurrence?: number; newName: string };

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
  /** Full (untruncated) diff length in UTF-16 characters: the same unit as diffLimit. */
  diffChars: number;
  diagnosticsBeforeCount: number;
};

const HEADER_PATH_PREFIXES = ['Index: ', '--- ', '+++ '] as const;

/**
 * Rewrite the file names in a unified diff's per-file HEADER blocks (`Index:` / `---` / `+++`,
 * everything before a file's first `@@`) to the workspace-relative form `rel` gives. Only names of
 * files the preview actually changed, and only in-root ones, are rewritten; hunk bodies are never
 * touched (a removed line reading `-- x` renders as `--- x` and must survive verbatim). A header
 * block starts at `Index: ` or the `====` separator: neither can open a hunk body line, which always
 * begins with ' ', '+', '-' or '\'.
 */
function relativizeDiffHeaders(diff: string, fileNames: string[], rel: Relativizer): string {
  const map = new Map<string, string>();
  for (const f of fileNames) {
    const r = rel(f);
    if (!r.external) map.set(f, r.path);
  }
  if (map.size === 0) return diff;
  let inHeader = true;
  return diff
    .split('\n')
    .map((line) => {
      if (line.startsWith('Index: ') || line.startsWith('====')) inHeader = true;
      else if (line.startsWith('@@')) inHeader = false;
      if (!inHeader) return line;
      const prefix = HEADER_PATH_PREFIXES.find((p) => line.startsWith(p));
      if (!prefix) return line;
      const rest = line.slice(prefix.length);
      const tab = rest.indexOf('\t');
      const name = tab < 0 ? rest : rest.slice(0, tab);
      const mapped = map.get(name);
      return mapped === undefined ? line : prefix + mapped + (tab < 0 ? '' : rest.slice(tab));
    })
    .join('\n');
}

/**
 * The bounded view of a staged preview that the TOOL returns. The full edit (every span, every
 * precondition) stays staged server-side under `editId`: capping this summary never changes what
 * rename_apply writes.
 */
export function summarizePreview(
  p: EditPreview,
  opts: { cap?: number; diffLimit?: number; rel?: Relativizer } = {},
): RenamePreviewSummary {
  const limit = opts.diffLimit ?? DEFAULT_DIFF_LIMIT;
  if (!Number.isInteger(limit) || limit < 0) throw new InvalidArgumentError('diffLimit must be a non-negative integer');
  const perFile = p.fileChanges.map((fc) => ({
    fileName: opts.rel ? opts.rel(fc.fileName).path : fc.fileName,
    changes: fc.textChanges.length,
  }));
  const capped = capList(perFile, opts.cap ?? DEFAULT_FILE_CAP);
  // Relativize BEFORE truncating/measuring, so diffLimit and diffChars describe what is returned.
  const diff = opts.rel ? relativizeDiffHeaders(p.diff, p.fileChanges.map((fc) => fc.fileName), opts.rel) : p.diff;
  return {
    editId: p.editId,
    workspaceId: p.workspaceId,
    totalFiles: capped.total,
    totalLocations: perFile.reduce((n, f) => n + f.changes, 0),
    files: capped.items,
    truncated: capped.truncated,
    diff: cutUnits(diff, limit),
    diffTruncated: diff.length > limit,
    diffChars: diff.length,
    diagnosticsBeforeCount: p.diagnosticsBefore.length,
  };
}

/** Resolve the producing ID after pin synchronization, including implicit-workspace previews. */
export function summarizeProducedPreview(rt: Runtime, preview: EditPreview, bounds: { cap?: number; diffLimit?: number }): RenamePreviewSummary {
  return summarizePreview(preview, { ...bounds, rel: relativizer(rt.registry.resolve(preview.workspaceId, { mutating: false }).rootDir) });
}

export const renamePreviewTool = {
  name: 'rename_preview',
  readOnly: true,
  description:
    'Compute a rename of the identifier at file:line (`text`) without writing. Returns an editId plus a SUMMARY: true file/location totals, the first files (cap default 50), the start of the unified diff (diffLimit chars, default 20000), both workspace-relative, and the pre-existing diagnostic count. The full edit stays staged: rename_apply applies every file regardless of the caps.',
  workerKind: 'renamePreview',
  inputSchema: {
    workspaceId: workspaceIdField,
    ...positionFields,
    newName: z.string().describe('The new identifier.'),
    ...previewBounds,
  },
  run: async (rt, args: { workspaceId?: string; cap?: number; diffLimit?: number } & RenameArgs) => {
    const { cap, diffLimit, ...rename } = args;
    const preview = await rt.renamePreview(rename);
    return summarizeProducedPreview(rt, preview, { cap, diffLimit });
  },
} satisfies ToolDescriptor & { workerKind: string };

// `_apply`, `apply_*` and `revert_*` are the only tools allowed to declare readOnly: false.
export const renameApplyTool = {
  name: 'rename_apply',
  readOnly: false,
  description:
    'Apply a previewed rename by editId, or refuse cleanly if a guarded file changed; a failed write restores all. files: workspace-relative, out-of-root in external; diagnosticsDelta {added, removed} items are {file, line, character, code, message} for diagnostic_details.',
  inputSchema: {
    workspaceId: writerWorkspaceIdField,
    editId: renameEditIdField,
  },
  run: async (rt, args: { workspaceId?: string; editId: string }) => {
    const r = await rt.renameApply(args);
    // Resolve AFTER the call: a missing/unknown workspaceId must still fail with the mutating error.
    return writerResult(r, rt.registry.resolve(args.workspaceId, { mutating: false }).rootDir);
  },
} satisfies ToolDescriptor;

export const applyWithVerifyTool = {
  name: 'apply_with_verify',
  readOnly: false,
  description:
    'Apply any staged edit by editId, then revert if it added a diagnostic (reverted:true + addedDiagnostics); else reverted:false (+ warning if unverifiable). files and diagnostics use relative paths and line/character.',
  inputSchema: {
    workspaceId: writerWorkspaceIdField,
    editId: editIdField,
  },
  run: async (rt, args: { workspaceId?: string; editId: string }) => {
    const r = await rt.renameApplyWithVerify(args);
    return writerResult(r, rt.registry.resolve(args.workspaceId, { mutating: false }).rootDir);
  },
} satisfies ToolDescriptor;

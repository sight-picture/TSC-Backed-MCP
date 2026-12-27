import { z } from 'zod';
import { MAX_CAP, MAX_DIFF_LIMIT } from '../core/caps.js';

// zod fragments shared by every agent-facing position tool, so the schema an agent pays for in
// tools/list is stated once and identically.

export const workspaceIdField = z.string().optional().describe('Omit only when exactly one workspace is loaded.');

// Writers (`_apply`, `apply_*`, `revert_*`) take the workspace explicitly; registration.test.ts
// enforces that every mutating tool's workspaceId is required.
export const writerWorkspaceIdField = z.string().describe('Required: mutating tools never guess the workspace.');

// Generic verify accepts an ID from any preview.
export const editIdField = z.string().describe('From any edit preview.');
export const renameEditIdField = z.string().describe('From rename_preview.');
export const previewBounds = {
  cap: z.number().int().min(1).max(MAX_CAP).optional().describe('Maximum files listed in the summary (default 50). Does not limit what apply writes.'),
  diffLimit: z.number().int().min(0).max(MAX_DIFF_LIMIT).optional().describe('Maximum diff characters returned (default 20000).'),
};

// The `sequence` every apply/revert result reports; revert_apply_by_sequence takes it back.
export const sequenceField = z.number().int().min(1).describe('An apply result\'s `sequence`.');

// Read tools take any file a loaded program contains (a lib .d.ts, an import-only file); rename and
// diagnostic_details need one a tsconfig lists (the owner rule, core/ownership.ts). Shared by every
// position tool, so each character here is paid ~12 times in tools/list (TOOLS_LIST_BYTES_CEILING).
export const fileField = z.string().describe('Relative/absolute path: any program file; rename/diagnostics: tsconfig-listed.');

export const capField = z.number().int().min(1).max(MAX_CAP).optional().describe('Maximum hits returned (default 100). `total` is always the true count.');

export const graphFields = {
  workspaceId: workspaceIdField,
  project: z.string().min(1).optional().describe('Workspace-relative or absolute tsconfig path.'),
  files: z.array(z.string().min(1)).min(1).optional().describe('Workspace-relative or absolute source paths.'),
  cap: capField,
};

export type GraphArgs = { workspaceId?: string; project?: string; files?: string[]; cap?: number };

export function normalizeTestGlob(pattern: string): string | undefined {
  const normalized = pattern.replaceAll('\\', '/').replace(/^(?:\.\/)+/, '');
  if (!normalized.trim() || /^(?:\/|!|[a-zA-Z]:)/.test(normalized) || /[\0{}[\]()]/.test(normalized)) return;
  if (normalized.split('/').some((part) => part !== '**' && part.includes('**'))) return;
  return normalized;
}

export const testReferenceFields = {
  ...graphFields,
  testGlobs: z.array(z.string().refine((pattern) => normalizeTestGlob(pattern) !== undefined)).min(1).optional()
    .describe('Replace defaults with positive relative globs. Use *, ? and whole-component **. Spell hidden and parent directories explicitly.'),
};

export type TestReferenceArgs = GraphArgs & { testGlobs?: string[] };

export const positionFields = {
  file: fileField,
  line: z.number().int().min(1).describe('1-based line, as shown by Read/grep.'),
  text: z.string().min(1).describe('Identifier on that line (whole token; no reserved words, comments, strings).'),
  occurrence: z.number().int().min(1).optional().describe('Which match when `text` repeats on the line (default 1).'),
};

/** A tool's inputSchema as sent in tools/list: a JSON Schema object with no dialect declaration. */
export type WireInputSchema = { type: 'object'; properties?: Record<string, object>; required?: string[]; [key: string]: unknown };

// zod's `.int()` emits the full safe-integer range as explicit bounds. No real argument comes near
// them, so they tell an agent nothing and are dropped from the wire. They are still enforced:
// tools/call parses arguments with the zod schema, which rejects an out-of-range integer.
const SAFE_INTEGER_BOUNDS: Readonly<Record<string, number>> = { maximum: Number.MAX_SAFE_INTEGER, minimum: -Number.MAX_SAFE_INTEGER };

function dropSafeIntegerBounds(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(dropSafeIntegerBounds);
  if (node === null || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node)) {
    if (Object.hasOwn(SAFE_INTEGER_BOUNDS, k) && v === SAFE_INTEGER_BOUNDS[k]) continue;
    out[k] = dropSafeIntegerBounds(v);
  }
  return out;
}

/**
 * The advertised JSON Schema for a tool's zod input shape. Same conversion the SDK uses (draft-7,
 * input side), minus the lossless overhead: the `$schema` URI (every schema would repeat it; without
 * it the spec's default dialect applies, and every keyword emitted here means the same in both) and
 * the safe-integer bounds above. Pure: identical shapes give identical output.
 */
export function toWireInputSchema(shape: z.ZodRawShape): WireInputSchema {
  const { $schema: _dialect, ...schema } = z.toJSONSchema(z.object(shape), { target: 'draft-7', io: 'input' });
  return dropSafeIntegerBounds(schema) as WireInputSchema;
}

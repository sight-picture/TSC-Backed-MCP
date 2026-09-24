import { z } from 'zod';

// zod fragments shared by every agent-facing position tool, so the schema an agent pays for in
// tools/list is stated once and identically.

export const workspaceIdField = z.string().optional().describe('Omit only when exactly one workspace is loaded.');

export const fileField = z.string().describe('Workspace-relative or absolute path of a source file owned by a loaded project.');

export const capField = z.number().int().min(1).optional().describe('Maximum hits returned (default 100). `total` is always the true count.');

export const positionFields = {
  file: fileField,
  line: z.number().int().min(1).describe('1-based line, as shown by Read/grep.'),
  text: z.string().min(1).describe('The identifier on that line (whole token; comments and strings are ignored).'),
  occurrence: z.number().int().min(1).optional().describe('Which match when `text` repeats on the line (default 1).'),
};

export type TextSpan = { start: number; length: number };
export type TextChange = { span: TextSpan; newText: string };
export type FileChange = { fileName: string; textChanges: TextChange[] };
/**
 * `line`/`character` are the 1-based agent position of `start` (worker-computed, see
 * compiler/diagnostics.ts); optional so hand-built literals stay valid. The delta identity
 * (core/diagnostics-delta.ts) ignores every position field.
 */
export type Diagnostic = { file: string; code: number; message: string; start?: number; line?: number; character?: number };
/** Internal host-to-tool warnings retain path identity until shaping; MCP output remains string[]. */
export type ApplyWarning = string | { kind: 'unchecked-files'; files: string[] };
/** `before`/`after` are the file TEXT pre-/post-edit (plain JSON, persistable). Undo hashes `after` on demand and refuses if the file matches neither side. */
export type UndoRecord = { sequence: number; files: { fileName: string; before: string; after: string }[] };
export type EditPreview = {
  editId: string;
  workspaceId: string;
  fileChanges: FileChange[];
  diff: string;
  affectedFiles: string[];
  preconditions: Record<string, string>;
  diagnosticsBefore: Diagnostic[];
};

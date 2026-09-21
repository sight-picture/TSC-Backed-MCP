export type TextSpan = { start: number; length: number };
export type TextChange = { span: TextSpan; newText: string };
export type FileChange = { fileName: string; textChanges: TextChange[] };
export type Diagnostic = { file: string; code: number; message: string; start?: number };
/** `after` is the sha256 (hashContent) of the content this apply wrote; undo refuses if the file no longer matches. */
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

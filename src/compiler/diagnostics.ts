import { normalizePath } from '../core/paths.js';
import type { Diagnostic } from '../core/types.js';

type Ls = any;

/** Syntactic then semantic diagnostics of one file, exactly as the compiler reports them. */
export function rawDiagnostics(ls: Ls, fileName: string): any[] {
  return [...(ls.getSyntacticDiagnostics(fileName) ?? []), ...(ls.getSemanticDiagnostics(fileName) ?? [])];
}

// THE one place a compiler diagnostic becomes our Diagnostic. rename_preview's diagnosticsBefore
// and apply's after-diagnostics both go through here, so the before/after sets of the delta are
// the same shape by construction and cannot drift.
export function collectDiagnostics(ls: Ls, ts: any, fileNames: string[]): Diagnostic[] {
  return fileNames.flatMap((fileName) =>
    rawDiagnostics(ls, fileName).map(
      (d: any): Diagnostic => ({
        file: normalizePath(d.file?.fileName ?? fileName),
        code: d.code,
        message: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
        start: d.start,
      }),
    ),
  );
}

import { normalizePath } from '../core/paths.js';
import { LineIndex } from '../core/position.js';
import type { Diagnostic } from '../core/types.js';

type Ls = any;

/** Syntactic then semantic diagnostics of one file, exactly as the compiler reports them. */
export function rawDiagnostics(ls: Ls, fileName: string): any[] {
  return [...(ls.getSyntacticDiagnostics(fileName) ?? []), ...(ls.getSemanticDiagnostics(fileName) ?? [])];
}

// THE one place a compiler diagnostic becomes our Diagnostic. rename_preview's diagnosticsBefore
// and apply's after-diagnostics both go through here, so the before/after sets of the delta are
// the same shape by construction and cannot drift.
// `line`/`character` (1-based, the agent's numbering) are computed here because only the worker holds
// the diagnosed text; they are presentation only and never part of the delta identity. A diagnostic
// without a source file or span sits at 1:1 and never feeds the line-index cache, as in reportFile.
// The message stays uncapped: it IS the delta identity.
export function collectDiagnostics(ls: Ls, ts: any, fileNames: string[]): Diagnostic[] {
  const indexes = new Map<string, LineIndex>();
  return fileNames.flatMap((fileName) =>
    rawDiagnostics(ls, fileName).map((d: any): Diagnostic => {
      const file = normalizePath(d.file?.fileName ?? fileName);
      const sourceText: string | undefined = d.file?.text;
      let line = 1;
      let character = 1;
      if (sourceText !== undefined && typeof d.start === 'number') {
        let index = indexes.get(file);
        if (!index) {
          index = new LineIndex(sourceText);
          indexes.set(file, index);
        }
        ({ line, character } = index.positionAt(d.start));
      }
      return {
        file,
        code: d.code,
        message: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
        start: d.start,
        line,
        character,
      };
    }),
  );
}

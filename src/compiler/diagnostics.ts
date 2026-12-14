import { normalizePath } from '../core/paths.js';
import { LineIndex } from '../core/position.js';
import type { Diagnostic } from '../core/types.js';
import type { TsDiagnostic, TsLanguageService, TsModule } from './ts-types.js';

/** What a diagnostics pass asks of the LanguageService. */
export type DiagnosticSource = Pick<TsLanguageService, 'getSyntacticDiagnostics' | 'getSemanticDiagnostics'>;

/** Syntactic then semantic diagnostics of one file, exactly as the compiler reports them. */
export function rawDiagnostics(ls: DiagnosticSource, fileName: string): TsDiagnostic[] {
  return [...(ls.getSyntacticDiagnostics(fileName) ?? []), ...(ls.getSemanticDiagnostics(fileName) ?? [])];
}

/**
 * 1-based line/character of a compiler diagnostic in `file`, via a per-file LineIndex cache. A
 * diagnostic without a source file or span (global/options diagnostics) sits at 1:1 and never feeds
 * the cache, so it cannot poison the positions of the file's real diagnostics.
 */
export function positionOf(d: TsDiagnostic, file: string, indexes: Map<string, LineIndex>): { line: number; character: number } {
  const sourceText: string | undefined = d.file?.text;
  if (sourceText === undefined || typeof d.start !== 'number') return { line: 1, character: 1 };
  let index = indexes.get(file);
  if (!index) {
    index = new LineIndex(sourceText);
    indexes.set(file, index);
  }
  return index.positionAt(d.start);
}

// THE one place a compiler diagnostic becomes our Diagnostic. rename_preview's diagnosticsBefore
// and apply's after-diagnostics both go through here, so the before/after sets of the delta are
// the same shape by construction and cannot drift.
// `line`/`character` (1-based, the agent's numbering) are computed here because only the worker holds
// the diagnosed text; they are presentation only and never part of the delta identity (positionOf).
// The message stays uncapped: it IS the delta identity.
export function collectDiagnostics(ls: DiagnosticSource, ts: TsModule, fileNames: string[]): Diagnostic[] {
  const indexes = new Map<string, LineIndex>();
  return fileNames.flatMap((fileName) =>
    rawDiagnostics(ls, fileName).map((d): Diagnostic => {
      const file = normalizePath(d.file?.fileName ?? fileName);
      const { line, character } = positionOf(d, file, indexes);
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

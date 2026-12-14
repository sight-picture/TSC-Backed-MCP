import { describe, expect, it } from 'vitest';
import { reportFile } from '../src/compiler/diagnostic-report.js';
import type { TsDiagnostic, TsModule } from '../src/compiler/ts-types.js';
import type { LineIndex } from '../src/core/position.js';

// A minimal stand-in for the loaded compiler instance (the code under test only reads these two members).
const Category = { Error: 1 };
const ts: Pick<TsModule, 'DiagnosticCategory' | 'flattenDiagnosticMessageText'> = {
  DiagnosticCategory: ['Warning', 'Error', 'Suggestion', 'Message'],
  flattenDiagnosticMessageText: (m) => String(m),
};

// A fake language service: reportFile only needs the two diagnostic getters.
const lsOf = (syntactic: TsDiagnostic[], semantic: TsDiagnostic[] = []) => ({
  getSyntacticDiagnostics: () => syntactic,
  getSemanticDiagnostics: () => semantic,
});

describe('reportFile', () => {
  const file = { fileName: 'C:/r/a.ts', text: 'const a = 1;\nconst b: string = a;\n' };

  it('a diagnostic without a source file or span is attributed to the queried file at 1:1', () => {
    const ls = lsOf([{ code: 5024, category: Category.Error, messageText: 'global' }]);
    const [r] = reportFile(ls, ts, 'C:/r/a.ts', new Map<string, LineIndex>());
    expect(r).toMatchObject({ file: 'C:/r/a.ts', line: 1, character: 1, start: 0, code: 5024, severity: 'error' });
  });

  it('a file-less diagnostic does not poison the line index used for the same file`s real diagnostics', () => {
    const ls = lsOf(
      [{ code: 5024, category: Category.Error, messageText: 'global' }],
      [{ code: 2322, category: Category.Error, messageText: 'bad', file, start: 13 + 6, length: 1 }],
    );
    const out = reportFile(ls, ts, 'C:/r/a.ts', new Map<string, LineIndex>());
    expect(out[1]).toMatchObject({ line: 2, character: 7, code: 2322 });
  });

  it('an unknown category degrades to `message`, and a long message is capped', () => {
    const ls = lsOf([{ code: 1, category: 99, messageText: 'x'.repeat(400), file, start: 0, length: 1 }]);
    const [r] = reportFile(ls, ts, 'C:/r/a.ts', new Map<string, LineIndex>());
    expect(r!.severity).toBe('message');
    expect(r!.message.length).toBe(301);
  });
});

describe('reportFile message cap', () => {
  it('never splits a surrogate pair at the cap', () => {
    const ls = lsOf([{ code: 1, category: Category.Error, messageText: 'a'.repeat(299) + '\u{1F600}' }]);
    const [r] = reportFile(ls, ts, 'C:/r/a.ts', new Map<string, LineIndex>());
    expect(r!.message).toBe('a'.repeat(299) + '\u2026');
  });
});

import { describe, expect, it } from 'vitest';
import {
  filterSeverity,
  mergeDiagnostics,
  summarize,
  topFiles,
  type DiagnosticReport,
} from '../src/core/diagnostics-summary.js';

const d = (file: string, start: number, code: number, over: Partial<DiagnosticReport> = {}): DiagnosticReport => ({
  file,
  start,
  code,
  line: 1,
  character: start + 1,
  severity: 'error',
  message: `m${code}`,
  ...over,
});

describe('mergeDiagnostics', () => {
  it('drops a diagnostic reported by two projects (same file, start, code, message)', () => {
    expect(mergeDiagnostics([d('/r/a.ts', 5, 1)], [d('/r/a.ts', 5, 1)])).toHaveLength(1);
  });

  it('keeps diagnostics that differ in code or message at the same position', () => {
    expect(mergeDiagnostics([d('/r/a.ts', 5, 1), d('/r/a.ts', 5, 2), d('/r/a.ts', 5, 1, { message: 'other' })])).toHaveLength(3);
  });

  it('sorts by file, then start, then code', () => {
    const merged = mergeDiagnostics([d('/r/b.ts', 1, 9), d('/r/a.ts', 8, 1), d('/r/a.ts', 2, 7), d('/r/a.ts', 2, 3)]);
    expect(merged.map((x) => `${x.file}:${x.start}:${x.code}`)).toEqual(['/r/a.ts:2:3', '/r/a.ts:2:7', '/r/a.ts:8:1', '/r/b.ts:1:9']);
  });

  it('is deterministic when only the message differs: same order whatever the input order', () => {
    const x = d('/r/a.ts', 5, 1, { message: 'zeta' });
    const y = d('/r/a.ts', 5, 1, { message: 'alpha' });
    expect(mergeDiagnostics([x, y]).map((m) => m.message)).toEqual(['alpha', 'zeta']);
    expect(mergeDiagnostics([y, x]).map((m) => m.message)).toEqual(['alpha', 'zeta']);
  });

  // Path identity follows pathKey: case-insensitive on win32, case-sensitive on POSIX.
  it.skipIf(process.platform !== 'win32')('dedups a file reported under differently-cased paths on win32', () => {
    expect(mergeDiagnostics([d('C:/R/a.ts', 5, 1)], [d('c:/r/A.ts', 5, 1)])).toHaveLength(1);
  });

  it.skipIf(process.platform === 'win32')('keeps differently-cased paths apart on POSIX (they are different files)', () => {
    expect(mergeDiagnostics([d('/r/a.ts', 5, 1)], [d('/r/A.ts', 5, 1)])).toHaveLength(2);
  });

  it('an empty input is an empty list', () => {
    expect(mergeDiagnostics()).toEqual([]);
    expect(mergeDiagnostics([], [])).toEqual([]);
  });
});

describe('filterSeverity', () => {
  it('keeps only the asked severity, or everything when none is asked', () => {
    const list = [d('/r/a.ts', 1, 1), d('/r/a.ts', 2, 2, { severity: 'warning' })];
    expect(filterSeverity(list, 'warning')).toHaveLength(1);
    expect(filterSeverity(list)).toHaveLength(2);
  });
});

describe('summarize', () => {
  it('counts by severity and by code, most frequent code first, ties broken by code', () => {
    const s = summarize([d('/r/a.ts', 1, 2322), d('/r/a.ts', 2, 2322), d('/r/b.ts', 1, 2304), d('/r/b.ts', 2, 7006, { severity: 'warning' })]);
    expect(s.total).toBe(4);
    expect(s.bySeverity).toEqual({ error: 3, warning: 1 });
    expect(s.byCode).toEqual([
      { code: 2322, count: 2 },
      { code: 2304, count: 1 },
      { code: 7006, count: 1 },
    ]);
  });

  it('limits byCode to the top N', () => {
    const list = Array.from({ length: 30 }, (_, i) => d('/r/a.ts', i, 1000 + i));
    const summary = summarize(list, 5);
    expect(summary.byCode).toHaveLength(5);
    expect(summary.total).toBe(30);
    expect(summary.byCodeOmitted).toBe(25);
  });

  it.each([[20, 0], [21, 1]])('counts omitted codes, not reports, among %i distinct codes', (distinct, omitted) => {
    const list = [d('/r/a.ts', 0, 100, { severity: 'warning' })];
    for (let code = distinct - 1; code >= 1; code--) {
      list.push(d('/r/a.ts', code, code), d('/r/b.ts', code, code));
    }
    list.push(d('/r/a.ts', 100, 100), d('/r/b.ts', 100, 100));
    expect(summarize(list)).toEqual({
      total: distinct * 2 + 1,
      bySeverity: { error: distinct * 2, warning: 1 },
      byCode: [{ code: 100, count: 3 }, ...Array.from({ length: 19 }, (_, i) => ({ code: i + 1, count: 2 }))],
      byCodeOmitted: omitted,
    });
  });

  it('an empty list is a zero summary, not an error', () => {
    expect(summarize([])).toEqual({ total: 0, bySeverity: {}, byCode: [], byCodeOmitted: 0 });
  });
});

describe('topFiles', () => {
  it('ranks files by diagnostic count, ties by path, limited to N', () => {
    const list = [d('/r/b.ts', 1, 1), d('/r/a.ts', 1, 1), d('/r/a.ts', 2, 1), d('/r/c.ts', 1, 1)];
    expect(topFiles(list, 2)).toEqual([
      { file: '/r/a.ts', count: 2 },
      { file: '/r/b.ts', count: 1 },
    ]);
  });

  it('an empty list has no top files', () => {
    expect(topFiles([])).toEqual([]);
  });
});

import { pathKey } from './paths.js';

// Pure: dedup, filter and aggregate diagnostic reports. The worker produces the reports; nothing
// here touches a compiler.

export type Severity = 'error' | 'warning' | 'suggestion' | 'message';

export type DiagnosticReport = {
  file: string;
  line: number;
  character: number;
  code: number;
  severity: Severity;
  message: string;
  start: number;
};

export type Summary = {
  total: number;
  bySeverity: Partial<Record<Severity, number>>;
  byCode: { code: number; count: number }[];
  byCodeOmitted: number;
};

export const SEVERITIES: readonly Severity[] = ['error', 'warning', 'suggestion', 'message'];

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Concatenate, drop duplicates (same file, start, code, message; first wins), sort by file, start,
 * code, message. The message tiebreak makes the order independent of the input order.
 */
export function mergeDiagnostics(...lists: DiagnosticReport[][]): DiagnosticReport[] {
  const seen = new Map<string, DiagnosticReport>();
  for (const list of lists) {
    for (const d of list) {
      const key = `${pathKey(d.file)}:${d.start}:${d.code}:${d.message}`;
      if (!seen.has(key)) seen.set(key, d);
    }
  }
  return [...seen.values()].sort(
    (a, b) =>
      compareStrings(pathKey(a.file), pathKey(b.file)) || a.start - b.start || a.code - b.code || compareStrings(a.message, b.message),
  );
}

export function filterSeverity(list: DiagnosticReport[], severity?: Severity): DiagnosticReport[] {
  return severity ? list.filter((d) => d.severity === severity) : list;
}

export function summarize(list: DiagnosticReport[], topCodes = 20): Summary {
  const bySeverity: Partial<Record<Severity, number>> = {};
  const codes = new Map<number, number>();
  for (const d of list) {
    bySeverity[d.severity] = (bySeverity[d.severity] ?? 0) + 1;
    codes.set(d.code, (codes.get(d.code) ?? 0) + 1);
  }
  const byCode = [...codes]
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count || a.code - b.code)
    .slice(0, topCodes);
  return { total: list.length, bySeverity, byCode, byCodeOmitted: codes.size - byCode.length };
}

export function topFiles(list: DiagnosticReport[], n = 20): { file: string; count: number }[] {
  const counts = new Map<string, { file: string; count: number }>();
  for (const d of list) {
    const key = pathKey(d.file);
    const entry = counts.get(key);
    if (entry) entry.count++;
    else counts.set(key, { file: d.file, count: 1 });
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || compareStrings(pathKey(a.file), pathKey(b.file)))
    .slice(0, n);
}

import { cutUnits } from '../core/text.js';
import { normalizePath } from '../core/paths.js';
import type { DiagnosticReport, Severity } from '../core/diagnostics-summary.js';
import { LineIndex } from '../core/position.js';
import { positionOf, rawDiagnostics } from './diagnostics.js';

// The AGENT-facing diagnostic shape (line/character/severity, capped message). collectDiagnostics
// stays the one place the position-insensitive delta identity is built; this only adds presentation.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ls = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ts = any;

const MESSAGE_LIMIT = 300;

export function severityOfCategory(ts: Ts, category: unknown): Severity {
  const name = ts.DiagnosticCategory[category as number] as string | undefined;
  switch (name) {
    case 'Error':
      return 'error';
    case 'Warning':
      return 'warning';
    case 'Suggestion':
      return 'suggestion';
    default:
      return 'message';
  }
}

/**
 * Diagnostics of one file as agent-facing reports. A diagnostic can lack a source file or a span
 * (global/options diagnostics): it is attributed to the queried file at 1:1 (offset 0); see positionOf.
 */
export function reportFile(ls: Ls, ts: Ts, fileName: string, indexes: Map<string, LineIndex>): DiagnosticReport[] {
  return rawDiagnostics(ls, fileName).map((d): DiagnosticReport => {
    const file = normalizePath(d.file?.fileName ?? fileName);
    const start: number = typeof d.start === 'number' ? d.start : 0;
    const { line, character } = positionOf(d, file, indexes);
    const message = ts.flattenDiagnosticMessageText(d.messageText, '\n') as string;
    return {
      file,
      line,
      character,
      code: d.code as number,
      severity: severityOfCategory(ts, d.category),
      message: message.length > MESSAGE_LIMIT ? `${cutUnits(message, MESSAGE_LIMIT)}…` : message,
      start,
    };
  });
}

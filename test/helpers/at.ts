import { readFileSync } from 'node:fs';
import { LineIndex, codeIdentifiers } from '../../src/core/position.js';

export type At = { file: string; line: number; text: string; occurrence?: number };

/**
 * The agent-facing position input for the `nth` appearance of `needle` in `file`. `needle` must
 * START at a code identifier and cover the whole of it (e.g. "greet('world')" addresses `greet`;
 * "greet" does not address `greeting`). `occurrence` is included only when the token is not the
 * first of its text on its line, exactly as a tool result would.
 */
export function at(file: string, needle: string, nth = 1): At {
  const text = readFileSync(file, 'utf8');
  const start = offsetOf(file, needle, nth);
  const index = new LineIndex(text);
  const tokens = codeIdentifiers(text);
  const tok = tokens.find((t) => t.start === start);
  // `needle` must cover the whole token: `greet` must not silently address `greeting`.
  if (!tok || needle.length < tok.text.length) {
    throw new Error(`needle ${JSON.stringify(needle)} #${nth} does not start with a whole code identifier in ${file}`);
  }
  const { line } = index.positionAt(start);
  const lineStart = index.lineStart(line);
  const occurrence = tokens.filter((t) => t.text === tok.text && t.start >= lineStart && t.start <= start).length;
  return { file, line, text: tok.text, ...(occurrence > 1 ? { occurrence } : {}) };
}

/** The 0-based offset of the `nth` appearance of `needle` in `file`. */
export function offsetOf(file: string, needle: string, nth = 1): number {
  const text = readFileSync(file, 'utf8');
  let from = -1;
  for (let i = 0; i < nth; i++) {
    from = text.indexOf(needle, from + 1);
    if (from < 0) throw new Error(`needle ${JSON.stringify(needle)} #${nth} not found in ${file}`);
  }
  return from;
}

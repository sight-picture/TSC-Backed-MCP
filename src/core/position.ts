import { InvalidArgumentError, LineOutOfRangeError, SymbolNotOnLineError } from './request-errors.js';

// Pure: no compiler, no fs. The worker feeds it the program's own BOM-stripped source text.

export type Token = { start: number; end: number; text: string };

/**
 * Line numbering as an AGENT sees it: Read/rg/grep output breaks lines on `\n` (and `\r\n`) only.
 * TypeScript's own line map also breaks on a lone `\r` and on U+2028/U+2029, which would silently
 * misalign every line number in a file containing them — so it is deliberately not used here.
 * Lines and characters are 1-based; characters are UTF-16 code units.
 */
export class LineIndex {
  readonly #starts: number[] = [0];

  constructor(readonly text: string) {
    for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) this.#starts.push(i + 1);
  }

  get lineCount(): number {
    return this.#starts.length;
  }

  lineStart(line: number): number {
    return this.#starts[line - 1]!;
  }

  /** Exclusive end of the line's text: before the `\n`, and before a `\r` that precedes it. */
  lineEnd(line: number): number {
    if (line >= this.#starts.length) return this.text.length;
    const nl = this.#starts[line]! - 1;
    return nl > this.lineStart(line) && this.text.charCodeAt(nl - 1) === 13 ? nl - 1 : nl;
  }

  lineText(line: number): string {
    return this.text.slice(this.lineStart(line), this.lineEnd(line));
  }

  positionAt(offset: number): { line: number; character: number } {
    let lo = 0;
    let hi = this.#starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.#starts[mid]! <= offset) lo = mid;
      else hi = mid - 1;
    }
    return { line: lo + 1, character: offset - this.#starts[lo]! + 1 };
  }
}

const isIdStart = (c: string): boolean => /[A-Za-z_$\u0080-\uffff]/.test(c);
const isIdPart = (c: string): boolean => /[A-Za-z0-9_$\u0080-\uffff]/.test(c);

/**
 * Every identifier, keyword and `#private` name that appears as CODE, in source order. Comments,
 * string contents and template-literal text are skipped; identifiers inside `${...}` are code.
 * Non-ASCII characters count as identifier characters (an approximation). Regex literals are NOT
 * recognised: their letters read as code (documented limit).
 */
export function codeIdentifiers(text: string): Token[] {
  const out: Token[] = [];
  const n = text.length;
  let i = 0;

  function template(): void {
    // `i` is just past an opening backtick or the `}` that closed a substitution
    while (i < n) {
      const c = text[i]!;
      if (c === '\\') {
        i += 2;
        continue;
      }
      if (c === '`') {
        i++;
        return;
      }
      if (c === '$' && text[i + 1] === '{') {
        i += 2;
        code(true);
        continue;
      }
      i++;
    }
  }

  function code(inSubstitution: boolean): void {
    let depth = 0;
    while (i < n) {
      const c = text[i]!;
      if (c === '/' && text[i + 1] === '/') {
        while (i < n && text[i] !== '\n') i++;
        continue;
      }
      if (c === '/' && text[i + 1] === '*') {
        const end = text.indexOf('*/', i + 2);
        i = end < 0 ? n : end + 2;
        continue;
      }
      if (c === '"' || c === "'") {
        i++;
        while (i < n && text[i] !== c && text[i] !== '\n') {
          if (text[i] === '\\') i++;
          i++;
        }
        if (text[i] === c) i++;
        continue;
      }
      if (c === '`') {
        i++;
        template();
        continue;
      }
      if (inSubstitution) {
        if (c === '{') depth++;
        else if (c === '}') {
          if (depth === 0) {
            i++;
            return;
          }
          depth--;
        }
      }
      if (isIdStart(c) || (c === '#' && i + 1 < n && isIdStart(text[i + 1]!))) {
        const start = i;
        i += c === '#' ? 2 : 1;
        while (i < n && isIdPart(text[i]!)) i++;
        out.push({ start, end: i, text: text.slice(start, i) });
        continue;
      }
      if (c >= '0' && c <= '9') {
        while (i < n) {
          const d = text[i]!;
          if (/[0-9A-Za-z_]/.test(d)) i++;
          else if (d === '.' && /[0-9]/.test(text[i + 1] ?? '')) i++;
          else break;
        }
        continue;
      }
      i++;
    }
  }

  code(false);
  return out;
}

/** Index of the first token whose start is >= `offset` (tokens are in source order). */
function lowerBound(tokens: Token[], offset: number): number {
  let lo = 0;
  let hi = tokens.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (tokens[mid]!.start < offset) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export type TokenQuery = { line: number; text: string; occurrence?: number };
export type ResolvedToken = { offset: number; line: number; character: number; occurrences: number };

/** Resolve `file:line` + `text` (+ `occurrence`) to an offset. Pass `tokens` to reuse a lex across calls. */
export function resolveToken(index: LineIndex, q: TokenQuery, tokens: Token[] = codeIdentifiers(index.text)): ResolvedToken {
  if (!Number.isInteger(q.line) || q.line < 1 || q.line > index.lineCount) {
    throw new LineOutOfRangeError(q.line, index.lineCount);
  }
  const occurrence = q.occurrence ?? 1;
  if (!Number.isInteger(occurrence) || occurrence < 1) {
    throw new InvalidArgumentError(`occurrence must be a positive integer; got ${String(occurrence)}`);
  }
  const lineStart = index.lineStart(q.line);
  const lineEnd = index.lineEnd(q.line);
  const onLine: Token[] = [];
  for (let i = lowerBound(tokens, lineStart); i < tokens.length && tokens[i]!.start < lineEnd; i++) onLine.push(tokens[i]!);
  const matches = onLine.filter((t) => t.text === q.text);
  const hit = matches[occurrence - 1];
  if (!hit) {
    const candidates = [...new Set(onLine.map((t) => t.text))].slice(0, 10);
    throw new SymbolNotOnLineError(q.line, q.text, candidates, matches.length, occurrence);
  }
  return { offset: hit.start, line: q.line, character: hit.start - lineStart + 1, occurrences: matches.length };
}

/**
 * Describe a compiler span so it can be fed back as the next call's input: its line/character, the
 * text, and `occ` = which occurrence of that token on its line it is. A span that is not the start
 * of a code token (or whose text differs from the token) reports occ 1.
 */
export function describeSpan(
  index: LineIndex,
  tokens: Token[],
  start: number,
  length: number,
): { line: number; character: number; text: string; occ: number } {
  const { line, character } = index.positionAt(start);
  const text = index.text.slice(start, start + length);
  const at = lowerBound(tokens, start);
  const isToken = tokens[at]?.start === start && tokens[at]?.text === text;
  let occ = 1;
  if (isToken) {
    occ = 0;
    for (let i = lowerBound(tokens, index.lineStart(line)); i <= at; i++) if (tokens[i]!.text === text) occ++;
  }
  return { line, character, text, occ };
}

/** True when `s` is exactly one identifier, keyword or `#private` name (no spaces, punctuation or expression). */
export function isIdentifierText(s: string): boolean {
  return /^#?[A-Za-z_$\u0080-\uffff][A-Za-z0-9_$\u0080-\uffff]*$/.test(s);
}

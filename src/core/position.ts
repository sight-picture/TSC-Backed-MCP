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

/**
 * Identifier characters, as a regex character-class body. Non-ASCII is approximated as
 * `\u0080-\uffff` (surrogate halves included, so astral letters stay one token) MINUS the Unicode
 * whitespace code points ECMAScript treats as separators: U+00A0, U+1680, U+2000-U+200A,
 * U+2028/U+2029, U+202F, U+205F, U+3000 and U+FEFF.
 */
const ID_START_CLASS =
  'A-Za-z_$\\u0080-\\u009f\\u00a1-\\u167f\\u1681-\\u1fff\\u200b-\\u2027\\u202a-\\u202e' +
  '\\u2030-\\u205e\\u2060-\\u2fff\\u3001-\\ufefe\\uff00-\\uffff';
const ID_START_RE = new RegExp(`[${ID_START_CLASS}]`);
const ID_PART_RE = new RegExp(`[${ID_START_CLASS}0-9]`);
const isIdStart = (c: string): boolean => ID_START_RE.test(c);
const isIdPart = (c: string): boolean => ID_PART_RE.test(c);

/** Keywords after which an expression (so a regex literal, not a division) starts. */
const REGEX_AFTER_KEYWORDS: ReadonlySet<string> = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else',
  'yield', 'await', 'default',
]);

/** A binding that follows one of these is what a for-`of` operator comes after (`for (const of of x)`). */
const DECLARATION_KEYWORDS: ReadonlySet<string> = new Set(['const', 'let', 'var']);

const isLineTerminator = (c: string | undefined): boolean =>
  c === '\n' || c === '\r' || c === '\u2028' || c === '\u2029';

/**
 * ECMAScript reserved words plus the strict-mode reserved words: they never name a symbol, so a
 * position query on one would silently answer about the adjacent declaration (`export` → the
 * exported function). `resolveToken` refuses them. `this` and `super` are exempt: they denote a
 * value at their own position, so the compiler answers about them, not a neighbour. TypeScript
 * contextual keywords (`type`, `async`, `of`, `declare`, `namespace`, ...) and primitive type
 * names (`string`, `number`, ...) are legal identifiers and stay addressable.
 */
export const RESERVED_WORDS: ReadonlySet<string> = new Set([
  'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do',
  'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'function', 'if', 'import', 'in',
  'instanceof', 'new', 'null', 'return', 'switch', 'throw', 'true', 'try', 'typeof', 'var', 'void',
  'while', 'with',
  // strict-mode reserved
  'implements', 'interface', 'let', 'package', 'private', 'protected', 'public', 'static', 'yield',
]);

/**
 * Every identifier, keyword and `#private` name that appears as CODE, in source order. Comments,
 * string contents, template-literal text, regex literals and a leading `#!` shebang line are
 * skipped; identifiers inside `${...}` are code. Keywords are lexed (other helpers step over
 * `export const` etc.), but a reserved word is not addressable by `resolveToken` (RESERVED_WORDS).
 * Non-ASCII characters count as identifier characters (an approximation), except the Unicode
 * whitespace separators (ID_START_CLASS).
 * A `/` starts a regex literal unless the previous token ends an operand: a non-keyword word or
 * member name, an `of` used as an identifier, a number, string, template or regex, `)`, `]`, `}`, or a
 * postfix `++`/`--`/`!` (then it is division).
 * An unclosed regex on its line falls back to division. Documented limit: a regex directly after
 * `)` or a block-closing `}` (`if (x) /re/.test(s)`), with or without an unspaced `!` between
 * (`if (x)!/re/.test(s)`), is read as division, so its letters read as code.
 */
export function codeIdentifiers(text: string): Token[] {
  return scanCodeIdentifiers(text).tokens;
}

/** Shared lexical scan; code slashes require compiler grammar for authoritative positions. */
export function scanCodeIdentifiers(text: string): { tokens: Token[]; hasCodeSlash: boolean } {
  let hasCodeSlash = false;
  const out: Token[] = [];
  const n = text.length;
  let i = 0;

  // Previous significant token, for regex-vs-division. Comments and whitespace do not change it.
  const NONE = 0;
  const WORD = 1;
  const OPERAND = 2;
  const PUNCT = 3;
  let prevKind = NONE;
  let prevText = '';
  let prevPos = -1;

  function regexAllowed(): boolean {
    if (prevKind === NONE) return true;
    if (prevKind === OPERAND) return false;
    if (prevKind === WORD) return REGEX_AFTER_KEYWORDS.has(prevText);
    if (prevText === ')' || prevText === ']' || prevText === '}') return false;
    // postfix `a++ / b`: the second `+`/`-` of a pair ends an operand
    if ((prevText === '+' || prevText === '-') && text[prevPos - 1] === prevText) return false;
    return true;
  }

  /** `i` is on the opening `/`. Skip the whole literal and its flags; false (nothing consumed) when unclosed on its line. */
  function regex(): boolean {
    let j = i + 1;
    let inClass = false;
    while (j < n) {
      const c = text[j]!;
      if (isLineTerminator(c)) return false;
      if (c === '\\') {
        if (j + 1 >= n || isLineTerminator(text[j + 1])) return false;
        j += 2;
        continue;
      }
      if (c === '[') inClass = true;
      else if (c === ']') inClass = false;
      else if (c === '/' && !inClass) {
        j++;
        while (j < n && isIdPart(text[j]!)) j++;
        i = j;
        return true;
      }
      j++;
    }
    return false;
  }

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
        prevKind = PUNCT;
        prevText = '{';
        prevPos = i - 1;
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
        while (i < n && !isLineTerminator(text[i])) i++;
        continue;
      }
      if (c === '/' && text[i + 1] === '*') {
        const end = text.indexOf('*/', i + 2);
        i = end < 0 ? n : end + 2;
        continue;
      }
      if (c === '/') hasCodeSlash = true;
      if (c === '/' && regexAllowed() && regex()) {
        prevKind = OPERAND;
        continue;
      }
      if (c === '"' || c === "'") {
        i++;
        while (i < n && text[i] !== c && text[i] !== '\n') {
          // a `\` line continuation consumes a CRLF as one unit
          if (text[i] === '\\') i += text[i + 1] === '\r' && text[i + 2] === '\n' ? 3 : 2;
          else i++;
        }
        if (text[i] === c) i++;
        prevKind = OPERAND;
        continue;
      }
      if (c === '`') {
        i++;
        template();
        prevKind = OPERAND;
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
        const word = text.slice(start, i);
        out.push({ start, end: i, text: word });
        // `of` is the for-of operator only after a binding; where an expression starts, or as the
        // declared name itself, it is an identifier.
        const ofIdentifier = word === 'of' && (regexAllowed() || (prevKind === WORD && DECLARATION_KEYWORDS.has(prevText)));
        // A member name ends an operand even when its spelling is a regex-prefix keyword.
        prevKind = ofIdentifier || (prevKind === PUNCT && prevText === '.') ? OPERAND : WORD;
        prevText = c === '#' ? '' : word;
        continue;
      }
      if (c >= '0' && c <= '9') {
        const start = i;
        // In `.5.toFixed()` the literal already has its dot.
        const afterDot = prevKind === PUNCT && prevText === '.';
        while (i < n) {
          const d = text[i]!;
          // A signed exponent belongs to a decimal literal; in `0x1E+2` the `E` is a hex digit and `+` adds.
          if ((d === 'e' || d === 'E') && /^[+-][0-9]/.test(text.slice(i + 1, i + 3)) && /^[0-9][0-9_]*(\.[0-9_]*)?$/.test(text.slice(start, i))) i += 2;
          else if (/[0-9A-Za-z_]/.test(d)) i++;
          else if (d === '.' && /[0-9]/.test(text[i + 1] ?? '')) i++;
          // `1.` is a complete literal; only a plain decimal integer can take a trailing dot. A name
          // written against the dot (`1.toString`) is not valid code and stays a token; an exponent is not a name.
          else if (
            d === '.' && !afterDot && /^(0|[1-9][0-9_]*)$/.test(text.slice(start, i)) &&
            (!isIdStart(text[i + 1] ?? ' ') || /^[eE][+-]?[0-9]/.test(text.slice(i + 1, i + 4)))
          ) i++;
          else break;
        }
        prevKind = OPERAND;
        continue;
      }
      if (c === '.' && text.slice(i, i + 3) === '...') {
        // Spread begins an expression; its final dot is not member access.
        prevKind = PUNCT;
        prevText = '...';
        prevPos = i;
        i += 3;
        continue;
      }
      // Postfix non-null `x!`: written against the operand it follows, which stays ended.
      if (c === '!' && text[i + 1] !== '=' && !regexAllowed() && !/\s/.test(text[i - 1]!)) {
        i++;
        continue;
      }
      if (!/\s/.test(c)) {
        prevKind = PUNCT;
        prevText = c;
        prevPos = i;
      }
      i++;
    }
  }

  if (text.startsWith('#!')) {
    while (i < n && !isLineTerminator(text[i])) i++;
  }
  code(false);
  return { tokens: out, hasCodeSlash };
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
  if (RESERVED_WORDS.has(q.text)) {
    const identifiers = [...new Set(onLine.map((t) => t.text).filter((t) => !RESERVED_WORDS.has(t)))].slice(0, 10);
    throw new SymbolNotOnLineError(q.line, q.text, identifiers, 0, occurrence, true);
  }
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

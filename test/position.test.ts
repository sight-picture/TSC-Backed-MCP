import { describe, expect, it } from 'vitest';
import { LineIndex, RESERVED_WORDS, codeIdentifiers, describeSpan, isIdentifierText, resolveToken } from '../src/core/position.js';
import { InvalidArgumentError, LineOutOfRangeError, SymbolNotOnLineError } from '../src/core/request-errors.js';

const names = (src: string) => codeIdentifiers(src).map((t) => t.text);

describe('LineIndex', () => {
  it('breaks lines on \\n and \\r\\n only, and excludes the break from the line text', () => {
    const ix = new LineIndex('a\nbb\r\nccc');
    expect(ix.lineCount).toBe(3);
    expect([1, 2, 3].map((n) => ix.lineText(n))).toEqual(['a', 'bb', 'ccc']);
    expect([1, 2, 3].map((n) => ix.lineStart(n))).toEqual([0, 2, 6]);
  });

  it('does NOT break on a lone \\r or U+2028: agents count lines the way Read/rg do, TypeScript does not', () => {
    expect(new LineIndex('a\rb').lineCount).toBe(1);
    expect(new LineIndex('a\u2028b').lineCount).toBe(1);
  });

  it('an empty file has one empty line; a trailing newline opens a final empty line', () => {
    const empty = new LineIndex('');
    expect(empty.lineCount).toBe(1);
    expect(empty.lineText(1)).toBe('');
    const trailing = new LineIndex('a\n');
    expect(trailing.lineCount).toBe(2);
    expect(trailing.lineText(2)).toBe('');
  });

  it('a CRLF blank line is empty, not "\\r"', () => {
    const ix = new LineIndex('x\r\n\r\ny');
    expect(ix.lineCount).toBe(3);
    expect(ix.lineText(2)).toBe('');
  });

  it('positionAt is 1-based and inverts lineStart', () => {
    const ix = new LineIndex('a\nbb\r\nccc');
    expect(ix.positionAt(0)).toEqual({ line: 1, character: 1 });
    expect(ix.positionAt(2)).toEqual({ line: 2, character: 1 });
    expect(ix.positionAt(6)).toEqual({ line: 3, character: 1 });
    expect(ix.positionAt(8)).toEqual({ line: 3, character: 3 });
  });
});

describe('codeIdentifiers', () => {
  it('finds identifiers and keywords in code', () => {
    expect(names('const a = f(b);')).toEqual(['const', 'a', 'f', 'b']);
  });

  it('excludes line comments and block comments, including a block comment spanning lines', () => {
    expect(names('const a = 1; // b c')).toEqual(['const', 'a']);
    expect(names('/* x\n y */ z')).toEqual(['z']);
    expect(names('/* never closed foo')).toEqual([]);
  });

  it('excludes string contents (either quote) and honours escapes', () => {
    expect(names(`"a b" + 'c d' + e`)).toEqual(['e']);
    expect(names("'it\\'s' + q")).toEqual(['q']);
  });

  it('an unterminated string ends at the newline, not at end of file', () => {
    expect(names('"abc\nfoo')).toEqual(['foo']);
  });

  it('excludes template text but includes identifiers inside ${} substitutions, at any nesting', () => {
    expect(names('x = `t ${y} u ${`n ${z}`}` ; w')).toEqual(['x', 'y', 'z', 'w']);
  });

  it('includes #private names as one token', () => {
    expect(names('class #p { #p = 1 }')).toEqual(['class', '#p', '#p']);
  });

  it('does not read numeric literals as identifiers', () => {
    expect(names('const n = 0xFF + 1e5 + 2.5;')).toEqual(['const', 'n']);
    expect(names('obj.method(1).x')).toEqual(['obj', 'method', 'x']);
  });

  it('treats non-ASCII letters as identifier characters', () => {
    expect(names('const é = 1')).toEqual(['const', 'é']);
  });

  it('DOCUMENTED LIMIT: regex literals are not recognised, so their letters read as code', () => {
    expect(names('x = /ab/.test(y)')).toEqual(['x', 'ab', 'test', 'y']);
  });
});

const SRC = [
  'const greeting = "hi";',
  'function greet(who: string) { return greet(who) + greeting; }',
  'foo(); // foo again',
  "const s = 'greet';",
  '\tconst tabbed = 1;',
  '',
].join('\n');

describe('resolveToken', () => {
  const ix = new LineIndex(SRC);

  it('resolves the first whole-token match and reports 1-based line/character and the occurrence count', () => {
    const r = resolveToken(ix, { line: 2, text: 'greet' });
    expect(r).toEqual({ offset: ix.lineStart(2) + 9, line: 2, character: 10, occurrences: 2 });
  });

  it('occurrence selects the nth match left to right', () => {
    const l2 = ix.lineText(2);
    const second = l2.indexOf('greet', l2.indexOf('greet') + 1);
    const r = resolveToken(ix, { line: 2, text: 'greet', occurrence: 2 });
    expect(r.character).toBe(second + 1);
    expect(r.offset).toBe(ix.lineStart(2) + second);
  });

  it('matches whole tokens only: `greet` is not found inside `greeting`, and the error lists what IS on the line', () => {
    const err = (() => {
      try {
        resolveToken(ix, { line: 1, text: 'greet' });
      } catch (e) {
        return e;
      }
    })();
    expect(err).toBeInstanceOf(SymbolNotOnLineError);
    expect((err as SymbolNotOnLineError).candidates).toEqual(['const', 'greeting']);
    expect((err as SymbolNotOnLineError).found).toBe(0);
  });

  it('text inside a line comment does not count', () => {
    const err = (() => {
      try {
        resolveToken(ix, { line: 3, text: 'foo', occurrence: 2 });
      } catch (e) {
        return e;
      }
    })();
    expect(err).toBeInstanceOf(SymbolNotOnLineError);
    expect((err as SymbolNotOnLineError).found).toBe(1);
  });

  it('text inside a string literal does not count', () => {
    expect(() => resolveToken(ix, { line: 4, text: 'greet' })).toThrowError(SymbolNotOnLineError);
  });

  it('a tab counts as one character', () => {
    expect(resolveToken(ix, { line: 5, text: 'tabbed' }).character).toBe(8);
  });

  it('character counts UTF-16 code units (a surrogate pair is two)', () => {
    const src = '/* \u{1F600} */ const value = 1;';
    const r = resolveToken(new LineIndex(src), { line: 1, text: 'value' });
    expect(r.character).toBe(src.indexOf('value') + 1);
  });

  it('works on CRLF files', () => {
    expect(resolveToken(new LineIndex('a\r\nb c'), { line: 2, text: 'c' }).character).toBe(3);
  });

  it('a line outside the file is LineOutOfRange, with the line count', () => {
    for (const line of [0, 7, 1.5, -3]) {
      const err = (() => {
        try {
          resolveToken(ix, { line, text: 'x' });
        } catch (e) {
          return e;
        }
      })();
      expect(err, String(line)).toBeInstanceOf(LineOutOfRangeError);
      expect((err as LineOutOfRangeError).lineCount).toBe(6);
    }
  });

  it('a non-positive or fractional occurrence is an InvalidArgument, not a silent first match', () => {
    for (const occurrence of [0, -1, 1.5]) {
      expect(() => resolveToken(ix, { line: 2, text: 'greet', occurrence }), String(occurrence)).toThrowError(
        InvalidArgumentError,
      );
    }
  });

  it('lists at most 10 distinct candidate tokens', () => {
    const line = Array.from({ length: 12 }, (_, i) => `a${i}`).join(' ');
    const err = (() => {
      try {
        resolveToken(new LineIndex(line), { line: 1, text: 'zz' });
      } catch (e) {
        return e;
      }
    })() as SymbolNotOnLineError;
    expect(err.candidates).toHaveLength(10);
    expect(err.candidates[0]).toBe('a0');
  });

  const thrown = (fn: () => unknown): SymbolNotOnLineError => {
    try {
      fn();
    } catch (e) {
      return e as SymbolNotOnLineError;
    }
    throw new Error('expected a throw');
  };

  it('a reserved word on the line is refused (it names no symbol), listing only the non-reserved tokens', () => {
    const err = thrown(() => resolveToken(ix, { line: 2, text: 'function' }));
    expect(err).toBeInstanceOf(SymbolNotOnLineError);
    expect(err.reserved).toBe(true);
    expect(err.candidates).toEqual(['greet', 'who', 'string', 'greeting']);
    expect(err.message).toBe('"function" is a reserved word, not a symbol; identifiers on line 2: greet, who, string, greeting');
  });

  it('every reserved word is refused, whether or not it is on the line; occurrence does not rescue it', () => {
    for (const text of ['return', 'export', 'class', 'const', 'default', 'new', 'let', 'yield', 'interface']) {
      const err = thrown(() => resolveToken(ix, { line: 2, text, occurrence: 1 }));
      expect(err, text).toBeInstanceOf(SymbolNotOnLineError);
      expect(err.reserved, text).toBe(true);
    }
  });

  it('TS contextual keywords and primitive type names used as names stay addressable, as do `this`/`super`', () => {
    const src = 'const o: string = type + async + of + this.x + super.y;';
    const lx = new LineIndex(src);
    for (const text of ['type', 'async', 'of', 'string', 'this', 'super']) {
      expect(resolveToken(lx, { line: 1, text }).character, text).toBe(src.indexOf(text) + 1);
    }
    for (const w of ['type', 'async', 'of', 'string', 'declare', 'namespace', 'this', 'super']) expect(RESERVED_WORDS.has(w), w).toBe(false);
  });

  it('line and occurrence are validated before the reserved-word refusal', () => {
    expect(() => resolveToken(ix, { line: 99, text: 'function' })).toThrowError(LineOutOfRangeError);
    expect(() => resolveToken(ix, { line: 2, text: 'function', occurrence: 0 })).toThrowError(InvalidArgumentError);
  });
});

describe('describeSpan', () => {
  it('reports which occurrence of the token on its line a span is, so a hit can be re-addressed', () => {
    const src = 'x(a, a, a);';
    const ix = new LineIndex(src);
    const toks = codeIdentifiers(src);
    const third = src.lastIndexOf('a');
    expect(describeSpan(ix, toks, third, 1)).toEqual({ line: 1, character: third + 1, text: 'a', occ: 3 });
    expect(describeSpan(ix, toks, src.indexOf('a'), 1).occ).toBe(1);
  });

  it('a span that is not the start of a code token reports occ 1 and the sliced text', () => {
    const src = 'a.b;';
    const d = describeSpan(new LineIndex(src), codeIdentifiers(src), 1, 2);
    expect(d).toEqual({ line: 1, character: 2, text: '.b', occ: 1 });
  });
});

describe('isIdentifierText', () => {
  it('accepts identifiers, $ and _ names and #private names', () => {
    for (const s of ['greet', '$x', '_y', '#p', 'a1', 'é']) expect(isIdentifierText(s), s).toBe(true);
  });

  it('rejects anything that is not a single identifier (an expression span, punctuation, empty)', () => {
    for (const s of ['', 'new Base()', '.b', 'a b', '1a', 'a-b']) expect(isIdentifierText(s), s).toBe(false);
  });
});

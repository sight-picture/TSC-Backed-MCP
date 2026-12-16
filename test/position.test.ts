import { describe, expect, it } from 'vitest';
import { LineIndex, RESERVED_WORDS, codeIdentifiers, describeSpan, resolveToken } from '../src/core/position.js';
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
    expect(names('greet($x, _y, this.#p, a1, é);')).toEqual(['greet', '$x', '_y', 'this', '#p', 'a1', 'é']);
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

  it('skips a regex literal and its flags, including a quote, backtick or // inside it', () => {
    expect(names('x = /ab/.test(y)')).toEqual(['x', 'test', 'y']);
    expect(names(`x = /a"b/g; after`)).toEqual(['x', 'after']);
    expect(names("x = /a'b/; after")).toEqual(['x', 'after']);
    expect(names('x = /a`b/; after')).toEqual(['x', 'after']);
    expect(names('x = /https?:\\/\\/host/i; after')).toEqual(['x', 'after']);
    expect(names('x = /a//; after')).toEqual(['x', 'after']);
  });

  it('tells regex from division by the previous token', () => {
    expect(names('q = a / b / c')).toEqual(['q', 'a', 'b', 'c']);
    expect(names('x = /ab/g')).toEqual(['x']);
    expect(names('f(a) / b / c')).toEqual(['f', 'a', 'b', 'c']);
    expect(names('arr[0] / b / c')).toEqual(['arr', 'b', 'c']);
    expect(names('i++ / b / c')).toEqual(['i', 'b', 'c']);
    expect(names('2 / b / c')).toEqual(['b', 'c']);
    expect(names('/ab/.test(s)')).toEqual(['test', 's']);
  });

  it('a / inside a [...] class does not close the regex', () => {
    expect(names('x = /[/"]x/; after')).toEqual(['x', 'after']);
    expect(names('x = /a\\/b"/; after')).toEqual(['x', 'after']);
  });

  it('a regex after an expression-starting keyword is a regex', () => {
    expect(names('return /ab/.test(s)')).toEqual(['return', 'test', 's']);
    expect(names('typeof /ab/')).toEqual(['typeof']);
    expect(names('`${/a"b/.source} ${c}`')).toEqual(['source', 'c']);
  });

  it('an unclosed regex on its line falls back to division', () => {
    expect(names('x = / a\nb / c')).toEqual(['x', 'a', 'b', 'c']);
  });

  it('DOCUMENTED LIMIT: a regex directly after `)` or a block `}` reads as division', () => {
    expect(names('if (x) /ab/.test(s)')).toEqual(['if', 'x', 'ab', 'test', 's']);
    expect(names('if (x) {} /ab/.test(s)')).toEqual(['if', 'x', 'ab', 'test', 's']);
    // unspaced, `!` after them reads as a postfix non-null
    expect(names('if (x)!/ab/.test(s)')).toEqual(['if', 'x', 'ab', 'test', 's']);
    expect(names('if (x) {}!/ab/.test(s)')).toEqual(['if', 'x', 'ab', 'test', 's']);
  });

  it('a \\ line continuation in a string consumes \\r\\n as one unit', () => {
    expect(names('const s = "a\\\r\nb c"; after')).toEqual(['const', 's', 'after']);
    expect(names("const s = 'a\\\nb c'; after")).toEqual(['const', 's', 'after']);
  });

  it('skips a leading #! shebang line', () => {
    expect(names('#!/usr/bin/env node\nconst a = 1;')).toEqual(['const', 'a']);
    expect(names('#!/usr/bin/env node')).toEqual([]);
    expect(names('a; #!x')).toEqual(['a', 'x']);
  });

  it('NBSP, U+FEFF and other Unicode whitespace separate identifiers', () => {
    expect(names('a b')).toEqual(['a', 'b']);
    expect(names('\uFEFFa\uFEFFb')).toEqual(['a', 'b']);
    expect(names('a　b c')).toEqual(['a', 'b', 'c']);
    expect(names('const 𝒳 = 1')).toEqual(['const', '𝒳']);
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

    for (const text of ['', 'new Base()', '.b', 'a b', '1a', 'a-b', 'a\u00a0b', '\ufeffa']) {
      expect(() => resolveToken(new LineIndex(text), { line: 1, text }), JSON.stringify(text)).toThrowError(SymbolNotOnLineError);
    }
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

describe('keyword member division', () => {
  it.each(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await', 'default'])(
    'treats member %s as an operand while preserving reserved-word query refusal',
    word => {
      const text = `a.${word} / b / c`;
      expect(names(text)).toEqual(['a', word, 'b', 'c']);
      expect(resolveToken(new LineIndex(text), { line: 1, text: 'b' }).offset).toBe(text.indexOf('b'));
      if (RESERVED_WORDS.has(word)) {
        expect(() => resolveToken(new LineIndex(text), { line: 1, text: word })).toThrowError(SymbolNotOnLineError);
      }
    },
  );
  it.each([
    ['x.in / 2 / y', ['x', 'in', 'y']],
    ['a?.of / b / c', ['a', 'of', 'b', 'c']],
    ['a /* before */ . /* after */ of / b / c', ['a', 'of', 'b', 'c']],
    ['a. // after dot\nof / b / c', ['a', 'of', 'b', 'c']],
    ['1..of / b / c', ['of', 'b', 'c']],
    ['`raw ${a.of / b / c}`', ['a', 'of', 'b', 'c']],
  ])('preserves operands in %s', (text, expected) => {
    expect(names(text as string)).toEqual(expected);
  });
  it.each([
    ['return /hidden/.test(value)', ['return', 'test', 'value']],
    ['typeof /hidden/', ['typeof']],
    ['for (const value of /hidden/) {}', ['for', 'const', 'value', 'of']],
    ['[...typeof /hidden/]', ['typeof']],
    ['[...await /hidden/]', ['await']],
    ['[... /hidden/.source]', ['source']],
  ])('retains genuine regex exclusion in %s', (text, expected) => {
    expect(names(text as string)).toEqual(expected);
  });
});

describe('slash context after `of`, postfix `!`, `default` and trailing-dot numbers', () => {
  const resolve = (src: string, text: string, occurrence?: number) =>
    resolveToken(new LineIndex(src), { line: 1, text, occurrence });

  it.each([
    'of / divisor / tail',
    'const of = 4; const r = of / divisor / tail;',
    'return of / divisor / tail',
    'f(of / divisor / tail)',
    'for (x of of / divisor / tail) {}',
    'export default of / divisor / tail;',
    'value! / divisor / tail',
    'value!! / divisor / tail',
    'a[0]! / divisor / tail',
    'f()! / divisor / tail',
    'a.b! / divisor / tail',
    '1. / divisor / tail',
  ])('reads division, not a regex, in %s', (src) => {
    expect(resolve(src, 'divisor').offset).toBe(src.indexOf('divisor'));
  });

  it('does not let a swallowed divisor shift occurrence numbering', () => {
    const src = 'value! / n / 2; n';
    expect(resolve(src, 'n', 2).offset).toBe(src.lastIndexOf('n'));
  });

  it('reads a regex after `export default`', () => {
    expect(names('export default /hidden/;')).toEqual(['export', 'default']);
  });

  it.each([
    'for (const v of /hidden/) {}',
    'for (const of of /hidden/) {}',
    'for (v of /hidden/) {}',
    'for (x.y of /hidden/) {}',
    'for await (const [a] of /hidden/) {}',
    'for (const {a} of /hidden/) {}',
    '!/hidden/.test(v)',
    '!!/hidden/.test(v)',
    'return!/hidden/.test(v)',
    'a !== /hidden/',
    'a != /hidden/',
    'a!==/hidden/',
    'if (a) !/hidden/.test(v)',
    'foo()\n!/hidden/.test(v)',
  ])('keeps the regex hidden in %s', (src) => {
    expect(names(src)).not.toContain('hidden');
  });

  it.each([
    ['0x1F.toString(16)', 'toString'],
    ['0b11.toString()', 'toString'],
    ['1e5.toFixed(2)', 'toFixed'],
    ['1n.toString()', 'toString'],
    ['.5.toFixed()', 'toFixed'],
    ['1.5.toFixed()', 'toFixed'],
    ['1..toString()', 'toString'],
    ['1e-7.toFixed(10)', 'toFixed'],
    ['2.5e+3.toFixed(n)', 'toFixed'],
    ['1e+21.toString()', 'toString'],
    ['1_000E-7.toFixed()', 'toFixed'],
    ['.5e+3.toFixed()', 'toFixed'],
    ['1.e+5.toFixed()', 'toFixed'],
    // not valid code, but a name the file shows must not vanish into the number
    ['1.toString()', 'toString'],
    ['1._e', '_e'],
    ['0x1E+2.toString()', 'toString'],
  ])('keeps the member name addressable in %s', (src, member) => {
    expect(resolve(src, member).offset).toBe(src.indexOf(member));
  });

  it.each([
    '1e+5 / divisor / tail',
    '1e-5/divisor/tail',
    '1.e+5 / divisor / tail',
    // `0x1E+2.` is an addition of two literals, not one with an exponent
    '0x1E+2. / divisor / tail',
  ])('reads division after the number in %s', (src) => {
    expect(resolve(src, 'divisor').offset).toBe(src.indexOf('divisor'));
  });

  it('does not take a hex `E` as an exponent before a name', () => {
    expect(names('0x1E+of / d / t')).toEqual(['of', 'd', 't']);
  });
});
import { scanCodeIdentifiers } from '../src/core/position.js';

describe('code slash metadata', () => {
  it.each([['// /', false], ['/* / */', false], ['#!/bin/node', false], ["'/';", false], ['a / b', true], ['a /= b', true], ['/re/', true]] as const)('tracks code slashes in %s', (text, expected) => {
    const result = scanCodeIdentifiers(text);
    expect(result.hasCodeSlash).toBe(expected);
    expect(result.tokens).toEqual(codeIdentifiers(text));
  });
});

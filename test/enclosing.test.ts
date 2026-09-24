import { describe, expect, it } from 'vitest';
import { enclosingChain, lineAnchor, type NavNode } from '../src/core/enclosing.js';
import { LineIndex, codeIdentifiers } from '../src/core/position.js';

// Source and a navigation tree shaped like the compiler's: a file-level root whose children are the
// declarations, each with `spans` covering the whole declaration.
const SRC = ['class A {', '  m() {', '    return 1;', '  }', '}', 'class One { p() {} q() {} }', ''].join('\n');
const off = (needle: string) => SRC.indexOf(needle);
const span = (start: number, end: number) => [{ start, length: end - start }];

const TREE: NavNode = {
  text: '<file>',
  kind: 'module',
  spans: span(0, SRC.length),
  childItems: [
    {
      text: 'A',
      kind: 'class',
      spans: span(off('class A'), off('}\nclass One') + 1),
      childItems: [{ text: 'm', kind: 'method', spans: span(off('m()'), off('  }') + 4) }],
    },
    {
      text: 'One',
      kind: 'class',
      spans: span(off('class One'), off('class One') + 'class One { p() {} q() {} }'.length),
      childItems: [
        { text: 'p', kind: 'method', spans: span(off('p()'), off('p() {}') + 6) },
        { text: 'q', kind: 'method', spans: span(off('q()'), off('q() {}') + 6) },
      ],
    },
  ],
};
const ix = new LineIndex(SRC);
const names = (o: number) => enclosingChain(TREE, o, ix).map((c) => c.name);

describe('enclosingChain', () => {
  it('returns the containing declarations outermost first, without the file-level root', () => {
    expect(names(off('return 1'))).toEqual(['A', 'm']);
  });

  it('a position outside every declaration has an empty chain', () => {
    expect(names(SRC.length)).toEqual([]);
  });

  it('reports 1-based line and endLine, where endLine is the line of the last character of the span', () => {
    const chain = enclosingChain(TREE, off('return 1'), ix);
    expect(chain[0]).toEqual({ name: 'A', kind: 'class', line: 1, endLine: 5 });
    expect(chain[1]).toEqual({ name: 'm', kind: 'method', line: 2, endLine: 4 });
  });

  it('a one-line class with two members: the chain follows the exact offset', () => {
    expect(names(off('class One'))).toEqual(['One']);
    expect(names(off('p()'))).toEqual(['One', 'p']);
    expect(names(off('q()'))).toEqual(['One', 'q']);
  });

  it('span ends are exclusive: the character just past a declaration is outside it', () => {
    const endOfA = off('}\nclass One') + 1;
    expect(names(endOfA - 1)).toEqual(['A']);
    expect(names(endOfA)).toEqual([]);
  });

  it('a declaration with several spans (merged declarations) contains any of them', () => {
    const tree: NavNode = {
      text: '<file>',
      kind: 'module',
      spans: span(0, 40),
      childItems: [{ text: 'M', kind: 'module', spans: [...span(0, 10), ...span(20, 30)] }],
    };
    const index = new LineIndex('x'.repeat(40));
    expect(enclosingChain(tree, 5, index).map((c) => c.name)).toEqual(['M']);
    expect(enclosingChain(tree, 25, index).map((c) => c.name)).toEqual(['M']);
    expect(enclosingChain(tree, 15, index).map((c) => c.name)).toEqual([]);
  });

  it('a merged declaration reports the first line of its first span and the last line of its last span', () => {
    const src = ['a', 'b', 'c', 'd', 'e', 'f', ''].join('\n');
    const tree: NavNode = {
      text: '<file>',
      kind: 'module',
      spans: span(0, src.length),
      childItems: [{ text: 'M', kind: 'module', spans: [...span(0, 3), ...span(8, 11)] }],
    };
    expect(enclosingChain(tree, 0, new LineIndex(src))).toEqual([{ name: 'M', kind: 'module', line: 1, endLine: 6 }]);
  });

  it('a node with no spans is never part of the chain and does not crash', () => {
    const tree: NavNode = {
      text: '<file>',
      kind: 'module',
      spans: [],
      childItems: [{ text: 'ghost', kind: 'class', spans: [] }],
    };
    expect(enclosingChain(tree, 0, new LineIndex('x'))).toEqual([]);
  });

  it('a tree with no children has an empty chain', () => {
    expect(enclosingChain({ text: '<file>', kind: 'module', spans: span(0, 3) }, 1, new LineIndex('abc'))).toEqual([]);
  });
});

describe('lineAnchor', () => {
  const anchor = (src: string, line: number) => lineAnchor(new LineIndex(src), line, codeIdentifiers(src));

  it('is the first non-whitespace column of an ordinary line', () => {
    const src = ['class A {', '    m() {}', '}'].join('\n');
    expect(anchor(src, 2)).toBe(src.indexOf('m()'));
    expect(anchor(src, 1)).toBe(0);
  });

  it('skips leading export/declare/const/let/var: a variable declaration span starts at its name', () => {
    const src = ['export const f = 1;', 'export declare let g: number;', 'var h = 2;'].join('\n');
    expect(anchor(src, 1)).toBe(src.indexOf('f ='));
    expect(anchor(src, 2)).toBe(src.indexOf('g:'));
    expect(anchor(src, 3)).toBe(src.indexOf('h ='));
  });

  it('does not skip a keyword that starts a declaration whose span includes it', () => {
    const src = ['export class K {}', 'export function fn() {}'].join('\n');
    expect(anchor(src, 1)).toBe(src.indexOf('class'));
    expect(anchor(src, 2)).toBe(src.indexOf('function'));
  });

  it('a blank, whitespace-only or comment-only line anchors at its first non-whitespace column (or its end)', () => {
    const src = ['x', '   ', '', '  // note', 'y'].join('\n');
    expect(anchor(src, 2)).toBe(src.indexOf('   ') + 3);
    expect(anchor(src, 3)).toBe(src.indexOf('\n\n') + 1);
    expect(anchor(src, 4)).toBe(src.indexOf('//'));
  });

  it('a line of only prefix keywords falls back to its first non-whitespace column', () => {
    expect(anchor('export\n', 1)).toBe(0);
  });

  it('skips `using` and `await using`: the declared resource span starts at its name', () => {
    const src = ['using r = open();', 'async function f() {', '  await using s = open();', '}', 'export using  t = open();'].join('\n');
    expect(anchor(src, 1)).toBe(src.indexOf('r ='));
    expect(anchor(src, 3)).toBe(src.indexOf('s ='));
    expect(anchor(src, 5)).toBe(src.indexOf('t ='));
  });

  it('does not skip `using`/`await` used as an identifier or an expression', () => {
    const src = ['using(x);', 'using = 1;', '  await f();', '  await using;', '  await using(x);'].join('\n');
    expect(anchor(src, 1)).toBe(0);
    expect(anchor(src, 2)).toBe(src.indexOf('using ='));
    expect(anchor(src, 3)).toBe(src.indexOf('await f'));
    expect(anchor(src, 4)).toBe(src.indexOf('await using;'));
    expect(anchor(src, 5)).toBe(src.indexOf('await using('));
  });

  it('`export default class {` anchors on `default`, inside the class span (which starts at `export`)', () => {
    const src = ['export default class {', '  m() {}', '}', ''].join('\n');
    const at = anchor(src, 1);
    expect(at).toBe(src.indexOf('default'));
    // Tree shaped as the compiler reports it: the anonymous class is named `default`, span from `export`.
    const tree: NavNode = {
      text: '<file>',
      kind: 'module',
      spans: span(0, src.length),
      childItems: [{ text: 'default', kind: 'class', spans: span(0, src.indexOf('}\n', src.indexOf('m()') + 6) + 1) }],
    };
    expect(enclosingChain(tree, at, new LineIndex(src)).map((c) => c.name)).toEqual(['default']);
  });

  it('a one-line destructuring anchors on the first binding name', () => {
    const src = ['const {a,b}=o;', 'export let [x, y] = arr;'].join('\n');
    expect(anchor(src, 1)).toBe(src.indexOf('a,'));
    expect(anchor(src, 2)).toBe(src.indexOf('x,'));
  });

  it('a multi-line `const {` with no name on the line anchors at the line start; its binding lines anchor on the names', () => {
    const src = ['const {', '  c,', '  d,', '} = o;'].join('\n');
    expect(anchor(src, 1)).toBe(0);
    expect(anchor(src, 2)).toBe(src.indexOf('c,'));
  });

  it('tokens of the file only up to the line end give the same anchor as the whole file', () => {
    const src = ['const s = `', 'export const not = 1;', '`;', 'export const f = 1;', '/* const g', '*/ const h = 1;'].join('\n');
    const index = new LineIndex(src);
    for (let line = 1; line <= index.lineCount; line++) {
      const bounded = lineAnchor(index, line, codeIdentifiers(src.slice(0, index.lineEnd(line))));
      expect(bounded).toBe(anchor(src, line));
    }
    // inside the template literal the line is text, not a declaration
    expect(anchor(src, 2)).toBe(index.lineStart(2));
    expect(anchor(src, 4)).toBe(src.indexOf('f ='));
  });
});

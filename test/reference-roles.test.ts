import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { resolveTypeScript } from '../src/compiler/resolve-typescript.js';
import { isTypePosition } from '../src/compiler/reference-roles.js';

// The analysed compiler is loaded dynamically, exactly as the worker does.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ts = resolveTypeScript(resolve('test/fixtures/flat')).ts as any;

function classify(code: string): boolean {
  const sf = ts.createSourceFile('a.ts', code, ts.ScriptTarget.ES2022, true);
  return isTypePosition(ts, sf, code.indexOf('Base'));
}

describe('isTypePosition: the closed list of type usages', () => {
  it.each([
    ['a variable annotation', 'let x: Base;'],
    ['a return type', 'function f(): Base { return null as any; }'],
    ['a type argument', 'type A = Array<Base>;'],
    ['a class `extends`', 'class D extends Base {}'],
    ['a class `implements`', 'class D implements Base {}'],
    ['a `new` expression', 'const b = new Base();'],
    ['an `as` assertion', 'const b = x as Base;'],
    ['a `satisfies` check', 'const b = x satisfies Base;'],
    ['the right side of a qualified type name', 'let x: ns.Base;'],
    ['a `new` through a namespace', 'const b = new ns.Base();'],
  ])('is a type position: %s', (_label, code) => {
    expect(classify(code)).toBe(true);
  });

  it.each([
    ['the declaration itself', 'class Base {}'],
    ['a value use', 'Base.make();'],
    ['an import specifier', "import { Base } from './x';"],
    ['a `typeof` query', 'let t: typeof Base;'],
    ['a property access', 'const v = obj.Base;'],
  ])('is NOT a type position: %s', (_label, code) => {
    expect(classify(code)).toBe(false);
  });

  it('a position that is not an identifier is not a type position', () => {
    const code = 'let x: Base;';
    const sf = ts.createSourceFile('a.ts', code, ts.ScriptTarget.ES2022, true);
    expect(isTypePosition(ts, sf, code.indexOf(':'))).toBe(false);
  });
});

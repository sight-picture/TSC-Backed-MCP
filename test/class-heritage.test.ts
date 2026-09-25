import { describe, expect, it } from 'vitest';
import { inClassHeritage } from './helpers/class-heritage.js';

// The real-repo smoke's verified-empty find_implementations branch is only as strong as this
// detector, so pin it on known shapes here, in the default lane (the smoke lane is opt-in).
describe('inClassHeritage', () => {
  const at = (src: string, ref: string): boolean => {
    const i = src.indexOf(ref);
    if (i < 0) throw new Error(`${ref} not in ${src}`);
    return inClassHeritage(src, i);
  };
  it('finds a reference in a class extends/implements clause', () => {
    expect(at('export class A extends Base {}', 'Base')).toBe(true);
    expect(at('class A extends B<T> implements I, J {}', 'J')).toBe(true);
    expect(at('const A = class implements I {}', 'I')).toBe(true);
  });
  it('ignores type arguments, constraints, other statements and non-class heritage', () => {
    expect(at('class E extends Component<Props, State> {}', 'Props')).toBe(false);
    expect(at('class A<T extends I> {}', 'I')).toBe(false);
    expect(at('class A extends B {}\nconst x: I = y;', 'I')).toBe(false);
    expect(at('interface J extends I {}', 'I')).toBe(false);
    expect(at('export interface I { a: number }', 'I')).toBe(false);
  });
});

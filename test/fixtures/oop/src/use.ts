import { Base, Derived, type Shape } from './shapes';

export function use(b: Base): string {
  b.name = 'renamed';
  const n: string = b.name;
  return b.greet() + n;
}

export function outer(): string {
  return use(new Derived());
}

export const shapes: Shape[] = [new Base()];

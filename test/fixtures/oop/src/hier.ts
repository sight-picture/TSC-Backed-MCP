export interface A {
  a(): void;
}
export interface B {
  b(): void;
}
export interface C extends A, B {}
export class Generic<T> {
  value!: T;
}
export class Multi extends Generic<string> implements A, B {
  a(): void {}
  b(): void {}
}
export class Deep extends Multi {}

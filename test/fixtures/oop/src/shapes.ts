export interface Shape {
  area(): number;
}

export class Base implements Shape {
  name = 'base';
  bare: string | undefined;
  area(): number {
    return 1;
  }
  greet(): string {
    return 'base';
  }
}

export class Derived extends Base {
  greet(): string {
    return 'derived';
  }
}

export class Leaf extends Derived {}

export abstract class Abs {
  abstract run(): void;
}

export class Impl extends Abs {
  run(): void {}
}

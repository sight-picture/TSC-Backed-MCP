import { describe, expect, it } from 'vitest';
import { assertSupportedNode } from './setup/global-build.js';

// The global setup only ever takes the success path, so the refusals of an unsupported Node and of an
// unreadable engines range are guarded here.
describe('assertSupportedNode', () => {
  it('refuses a Node below the engines floor, naming both', () => {
    expect(() => assertSupportedNode('23.99.0', '>=24')).toThrow('Unsupported Node 23.99.0: this repo requires node >=24');
  });

  it('accepts a Node at the engines floor', () => {
    expect(() => assertSupportedNode('24.0.0', '>=24')).not.toThrow();
  });

  it.each(['^24', '>=24.1', undefined])('refuses the engines range %j, which is not ">=<major>"', (engines) => {
    expect(() => assertSupportedNode('24.0.0', engines)).toThrow('engines.node must be a ">=<major>" range');
  });
});

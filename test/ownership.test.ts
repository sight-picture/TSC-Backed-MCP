import { describe, expect, it } from 'vitest';
import { NoOwnerError, ownerMap, resolveOwner } from '../src/core/ownership.js';
import { pathKey } from '../src/core/paths.js';
import type { ConfigNode } from '../src/core/tsconfig-graph.js';

const app: ConfigNode = { path: '/r/app.json', references: [], fileNames: ['/r/src/a.ts', '/r/src/shared.ts'] };
const node: ConfigNode = { path: '/r/node.json', references: [], fileNames: ['/r/vite.config.ts'] };

describe('resolveOwner', () => {
  it('routes a file to its sole owning project', () => {
    expect(resolveOwner('/r/src/a.ts', [app, node]).path).toBe('/r/app.json');
    expect(resolveOwner('/r/vite.config.ts', [app, node]).path).toBe('/r/node.json');
  });

  // ONE rule for every tool: a file listed by several projects is owned by the first in the given
  // (workspace graph) order. No tool has a `project` argument to break a tie, so an error would be a dead end.
  it('a file listed by several projects is owned by the FIRST in the given (graph) order', () => {
    const also: ConfigNode = { path: '/r/node.json', references: [], fileNames: ['/r/src/shared.ts'] };
    expect(resolveOwner('/r/src/shared.ts', [app, also]).path).toBe('/r/app.json');
    expect(resolveOwner('/r/src/shared.ts', [also, app]).path).toBe('/r/node.json');
  });

  it('ownerMap applies the same rule to every file at once', () => {
    const also: ConfigNode = { path: '/r/node.json', references: [], fileNames: ['/r/src/shared.ts', '/r/vite.config.ts'] };
    const owners = ownerMap([also, app], (p) => p.fileNames);
    expect(owners.get(pathKey('/r/src/shared.ts'))?.path).toBe('/r/node.json');
    expect(owners.get(pathKey('/r/src/a.ts'))?.path).toBe('/r/app.json');
    expect(owners.get(pathKey('/r/src/orphan.ts'))).toBeUndefined();
  });

  it('errors naming registered projects when nothing owns the file', () => {
    try {
      resolveOwner('/r/src/orphan.ts', [app, node]);
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(NoOwnerError);
      expect((e as NoOwnerError).registered).toHaveLength(2);
    }
  });

  it('does NOT treat a transitively imported file as owned', () => {
    // shared.ts is imported by node.json's program but is not in its config
    // fileNames; counting imports would make routing a coin flip.
    const importer: ConfigNode = { path: '/r/node.json', references: [], fileNames: ['/r/vite.config.ts'] };
    expect(resolveOwner('/r/src/shared.ts', [app, importer]).path).toBe('/r/app.json');
  });

  it('is separator-insensitive on every platform', () => {
    expect(resolveOwner('\\r\\src\\a.ts', [app, node]).path).toBe('/r/app.json');
  });

  it('collapses .. segments in the candidate before comparing', () => {
    expect(resolveOwner('/r/src/../src/a.ts', [app, node]).path).toBe('/r/app.json');
  });

  it('collapses .. segments in the project fileNames too', () => {
    const odd: ConfigNode = { path: '/r/odd.json', references: [], fileNames: ['/r/x/../lib/z.ts'] };
    expect(resolveOwner('/r/lib/z.ts', [odd]).path).toBe('/r/odd.json');
  });

  it.skipIf(process.platform !== 'win32')('folds case on win32', () => {
    expect(resolveOwner('\\r\\SRC\\A.ts', [app, node]).path).toBe('/r/app.json');
  });

  it.skipIf(process.platform === 'win32')('is case-sensitive on POSIX', () => {
    expect(() => resolveOwner('/r/SRC/A.ts', [app, node])).toThrowError(NoOwnerError);
  });
});

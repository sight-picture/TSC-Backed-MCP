import { describe, expect, it } from 'vitest';
import {
  EmptyGraphError,
  TsconfigCycleError,
  resolveGraph,
  type ConfigNode,
} from '../src/core/tsconfig-graph.js';

function reader(table: Record<string, ConfigNode>) {
  return (p: string) => {
    const n = table[p];
    if (!n) throw new Error(`no config at ${p}`);
    return n;
  };
}

describe('resolveGraph path identity', () => {
  it('treats two spellings of the same project path as one node', () => {
    const app = { path: '/r/app.json', references: [], fileNames: ['/r/src/a.ts'] };
    const t = {
      '/r/tsconfig.json': {
        path: '/r/tsconfig.json',
        references: ['/r/app.json', '/r/sub/../app.json'],
        fileNames: [],
      },
      '/r/app.json': app,
      '/r/sub/../app.json': app,
    };
    expect(resolveGraph('/r/tsconfig.json', reader(t))).toHaveLength(1);
  });
});

describe('resolveGraph', () => {
  it('returns a single node for a flat config', () => {
    const t = { '/r/tsconfig.json': { path: '/r/tsconfig.json', references: [], fileNames: ['/r/src/a.ts'] } };
    expect(resolveGraph('/r/tsconfig.json', reader(t)).map((n) => n.path)).toEqual(['/r/tsconfig.json']);
  });

  it('expands a solution-style root into its referenced projects', () => {
    const t = {
      '/r/tsconfig.json': { path: '/r/tsconfig.json', references: ['/r/app.json', '/r/node.json'], fileNames: [] },
      '/r/app.json': { path: '/r/app.json', references: [], fileNames: ['/r/src/a.ts'] },
      '/r/node.json': { path: '/r/node.json', references: [], fileNames: ['/r/vite.config.ts'] },
    };
    expect(resolveGraph('/r/tsconfig.json', reader(t)).map((n) => n.path).sort()).toEqual([
      '/r/app.json',
      '/r/node.json',
    ]);
  });

  it('refuses a reference cycle and names it', () => {
    const t = {
      '/r/a.json': { path: '/r/a.json', references: ['/r/b.json'], fileNames: ['/r/a.ts'] },
      '/r/b.json': { path: '/r/b.json', references: ['/r/a.json'], fileNames: ['/r/b.ts'] },
    };
    try {
      resolveGraph('/r/a.json', reader(t));
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(TsconfigCycleError);
      expect((e as TsconfigCycleError).cycle).toContain('/r/a.json');
    }
  });

  it('refuses a solution root that yields zero file-bearing projects', () => {
    const t = {
      '/r/tsconfig.json': { path: '/r/tsconfig.json', references: ['/r/empty.json'], fileNames: [] },
      '/r/empty.json': { path: '/r/empty.json', references: [], fileNames: [] },
    };
    expect(() => resolveGraph('/r/tsconfig.json', reader(t))).toThrowError(EmptyGraphError);
  });

  it('visits a diamond reference only once', () => {
    const t = {
      '/r/root.json': { path: '/r/root.json', references: ['/r/l.json', '/r/r.json'], fileNames: [] },
      '/r/l.json': { path: '/r/l.json', references: ['/r/base.json'], fileNames: ['/r/l.ts'] },
      '/r/r.json': { path: '/r/r.json', references: ['/r/base.json'], fileNames: ['/r/r.ts'] },
      '/r/base.json': { path: '/r/base.json', references: [], fileNames: ['/r/base.ts'] },
    };
    const got = resolveGraph('/r/root.json', reader(t)).map((n) => n.path);
    expect(got.filter((p) => p === '/r/base.json')).toHaveLength(1);
  });
});

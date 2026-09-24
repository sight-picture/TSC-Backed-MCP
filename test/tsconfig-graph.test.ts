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

function cycleOf(root: string, table: Record<string, ConfigNode>): string[] {
  let caught: unknown;
  try {
    resolveGraph(root, reader(table));
  } catch (e) {
    caught = e;
  }
  expect(caught).toBeInstanceOf(TsconfigCycleError);
  return (caught as TsconfigCycleError).cycle;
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

  it('refuses a self-referencing project and names the one-hop cycle', () => {
    const t = {
      '/r/a.json': { path: '/r/a.json', references: ['/r/a.json'], fileNames: ['/r/a.ts'] },
    };
    expect(cycleOf('/r/a.json', t)).toEqual(['/r/a.json', '/r/a.json']);
  });

  it('refuses a mutual reference cycle and names it in traversal order', () => {
    const t = {
      '/r/a.json': { path: '/r/a.json', references: ['/r/b.json'], fileNames: ['/r/a.ts'] },
      '/r/b.json': { path: '/r/b.json', references: ['/r/a.json'], fileNames: ['/r/b.ts'] },
    };
    expect(cycleOf('/r/a.json', t)).toEqual(['/r/a.json', '/r/b.json', '/r/a.json']);
  });

  it('refuses a 3-hop cycle below a solution root, starting at the first repeated node', () => {
    const t = {
      '/r/tsconfig.json': { path: '/r/tsconfig.json', references: ['/r/a.json'], fileNames: [] },
      '/r/a.json': { path: '/r/a.json', references: ['/r/b.json'], fileNames: ['/r/a.ts'] },
      '/r/b.json': { path: '/r/b.json', references: ['/r/c.json'], fileNames: ['/r/b.ts'] },
      '/r/c.json': { path: '/r/c.json', references: ['/r/a.json'], fileNames: ['/r/c.ts'] },
    };
    expect(cycleOf('/r/tsconfig.json', t)).toEqual(['/r/a.json', '/r/b.json', '/r/c.json', '/r/a.json']);
  });

  it('detects a cycle closed through a second spelling and reports the raw spellings', () => {
    const a = { path: '/r/a.json', references: ['/r/b.json'], fileNames: ['/r/a.ts'] };
    const t = {
      '/r/a.json': a,
      '/r/b.json': { path: '/r/b.json', references: ['/r/sub/../a.json'], fileNames: ['/r/b.ts'] },
      '/r/sub/../a.json': a,
    };
    expect(cycleOf('/r/a.json', t)).toEqual(['/r/a.json', '/r/b.json', '/r/sub/../a.json']);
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

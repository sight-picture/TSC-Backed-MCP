import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  capHits,
  dedupSymbols,
  groupUsage,
  mergeHits,
  pickDirections,
  shapeUsage,
  USAGE_DEFAULT_CAP,
  type RawHit,
} from '../src/core/results.js';

const hit = (file: string, start: number, over: Partial<RawHit> = {}): RawHit => ({
  file,
  start,
  length: 3,
  line: 1,
  character: start + 1,
  text: 'foo',
  src: 'foo();',
  ...over,
});
const rel = (f: string) => (f.startsWith('/r/') ? { path: f.slice(3), external: false } : { path: f, external: true });

describe('mergeHits', () => {
  it('drops a hit reported by two projects (same file, start and length) and keeps the first', () => {
    const a = hit('/r/a.ts', 5, { src: 'from A' });
    const b = hit('/r/a.ts', 5, { src: 'from B' });
    expect(mergeHits([a], [b])).toEqual([a]);
  });

  it('keeps hits that differ only in length, and sorts by file then start for a stable answer', () => {
    const merged = mergeHits([hit('/r/b.ts', 1), hit('/r/a.ts', 9), hit('/r/a.ts', 2), hit('/r/a.ts', 2, { length: 5 })]);
    expect(merged.map((h) => `${h.file}:${h.start}:${h.length}`)).toEqual([
      '/r/a.ts:2:3',
      '/r/a.ts:2:5',
      '/r/a.ts:9:3',
      '/r/b.ts:1:3',
    ]);
  });
});

describe('shapeUsage', () => {
  it('groups by relative path with the path stated once', () => {
    const env = shapeUsage([hit('/r/a.ts', 1), hit('/r/a.ts', 8, { line: 3 }), hit('/r/b/c.ts', 2)], { rel });
    expect(Object.keys(env.results)).toEqual(['a.ts', 'b/c.ts']);
    expect(env.results['a.ts']).toEqual([
      { line: 1, text: 'foo', src: 'foo();' },
      { line: 3, text: 'foo', src: 'foo();' },
    ]);
    expect(env).toMatchObject({ total: 3, omitted: 0, truncated: false });
  });

  it('counts total AFTER dedup, so two projects reporting one hit is one hit', () => {
    const env = shapeUsage([hit('/r/a.ts', 1), hit('/r/a.ts', 1)], { rel });
    expect(env.total).toBe(1);
  });

  it('caps at 100 by default and reports the true total, omitted and truncated (cap and cap+1)', () => {
    const many = Array.from({ length: USAGE_DEFAULT_CAP + 1 }, (_, i) => hit('/r/a.ts', i));
    const over = shapeUsage(many, { rel });
    expect(over.total).toBe(USAGE_DEFAULT_CAP + 1);
    expect(over.omitted).toBe(1);
    expect(over.truncated).toBe(true);
    expect(over.results['a.ts']).toHaveLength(USAGE_DEFAULT_CAP);
    const exact = shapeUsage(many.slice(0, USAGE_DEFAULT_CAP), { rel });
    expect(exact).toMatchObject({ total: USAGE_DEFAULT_CAP, omitted: 0, truncated: false });
  });

  it('honours an explicit cap', () => {
    const env = shapeUsage([hit('/r/a.ts', 1), hit('/r/a.ts', 2), hit('/r/a.ts', 3)], { rel, cap: 2 });
    expect(env).toMatchObject({ total: 3, omitted: 1, truncated: true });
  });

  it('rejects a non-positive cap instead of returning nothing', () => {
    expect(() => shapeUsage([hit('/r/a.ts', 1)], { rel, cap: 0 })).toThrowError(/cap must be a positive integer/);
  });

  it('lists files outside the root by their absolute path in `external`', () => {
    const env = shapeUsage([hit('/r/a.ts', 1), hit('/elsewhere/x.ts', 1)], { rel });
    expect(Object.keys(env.results)).toEqual(['a.ts', '/elsewhere/x.ts']);
    expect(env.external).toEqual(['/elsewhere/x.ts']);
  });

  it('emits occ only when it is 2 or more, and w only when true', () => {
    const env = shapeUsage([hit('/r/a.ts', 1, { occ: 1 }), hit('/r/a.ts', 5, { occ: 2, w: true })], { rel });
    expect(env.results['a.ts']![0]).not.toHaveProperty('occ');
    expect(env.results['a.ts']![0]).not.toHaveProperty('w');
    expect(env.results['a.ts']![1]).toMatchObject({ occ: 2, w: true });
  });

  it('carries projects and failed only when given (failed only when non-empty), keeping the envelope small otherwise', () => {
    const bare = shapeUsage([hit('/r/a.ts', 1)], { rel, failed: [] });
    expect(bare).not.toHaveProperty('projects');
    expect(bare).not.toHaveProperty('failed');
    expect(bare).not.toHaveProperty('external');
    const full = shapeUsage([hit('/r/a.ts', 1)], {
      rel,
      projects: ['/r/tsconfig.json'],
      failed: [{ project: '/r/c.json', code: 'InvalidTsconfig', message: 'bad' }],
    });
    expect(full.projects).toEqual(['/r/tsconfig.json']);
    expect(full.failed).toHaveLength(1);
  });

  it('an empty result is a well-formed envelope', () => {
    expect(shapeUsage([], { rel })).toEqual({ results: {}, total: 0, omitted: 0, truncated: false });
  });
});

describe('capHits + groupUsage (worker caps, host groups)', () => {
  it('capHits dedups first, so total is the true post-dedup count, then caps at 100 by default', () => {
    const hits = [...Array.from({ length: 150 }, (_, i) => hit('/r/a.ts', i)), hit('/r/a.ts', 3)];
    const c = capHits(hits);
    expect(c.total).toBe(150);
    expect(c.items).toHaveLength(100);
    expect(c).toMatchObject({ omitted: 50, truncated: true });
  });

  it('with rootDir, in-root hits are capped ahead of external ones that sort earlier by absolute path', () => {
    // '/a/node_modules' sorts before '/r/' by pathKey, so without rootDir the externals fill the cap
    const externals = [hit('/a/node_modules/x.d.ts', 1), hit('/a/node_modules/x.d.ts', 9), hit('/a/y.ts', 4)];
    const inRoot = [hit('/r/b.ts', 7), hit('/r/a.ts', 2)];
    const hits = [...inRoot, ...externals];

    expect(capHits(hits, 2).items.map((h) => h.file)).toEqual(['/a/node_modules/x.d.ts', '/a/node_modules/x.d.ts']);

    const c = capHits(hits, 2, '/r');
    expect(c.items.map((h) => [h.file, h.start])).toEqual([['/r/a.ts', 2], ['/r/b.ts', 7]]);
    expect(c).toMatchObject({ total: 5, omitted: 3, truncated: true });
  });

  it('with rootDir, order is in-root then external, each by path then start; a sibling-prefixed dir is external', () => {
    const hits = [hit('/r2/z.ts', 1), hit('/r/b.ts', 3), hit('/a/x.ts', 5), hit('/r/b.ts', 1), hit('/a/x.ts', 2)];
    const c = capHits(hits, undefined, '/r/');
    expect(c.items.map((h) => `${h.file}:${h.start}`)).toEqual(['/r/b.ts:1', '/r/b.ts:3', '/a/x.ts:2', '/a/x.ts:5', '/r2/z.ts:1']);
    expect(c).toMatchObject({ total: 5, omitted: 0, truncated: false });
  });

  it('groupUsage groups but never re-caps: it trusts the worker totals even when items < total', () => {
    const env = groupUsage({ items: [hit('/r/a.ts', 1)], total: 500, omitted: 499, truncated: true }, { rel });
    expect(env).toMatchObject({ total: 500, omitted: 499, truncated: true });
    expect(env.results['a.ts']).toHaveLength(1);
  });
});

describe('dedupSymbols', () => {
  it('dedups on file+start, first wins, and preserves the compiler ranking order', () => {
    const items = [
      { name: 'b', file: '/r/a.ts', start: 4 },
      { name: 'a', file: '/r/a.ts', start: 1 },
      { name: 'b-dup', file: '/r/a.ts', start: 4 },
    ];
    expect(dedupSymbols(items).map((i) => i.name)).toEqual(['b', 'a']);
  });
});

describe('pickDirections', () => {
  it('returns only the requested side, or both', () => {
    expect(pickDirections('callers', ['c'], ['e'])).toEqual({ callers: ['c'] });
    expect(pickDirections('callees', ['c'], ['e'])).toEqual({ callees: ['e'] });
    expect(pickDirections('both', ['c'], ['e'])).toEqual({ callers: ['c'], callees: ['e'] });
  });
});

describe('kind', () => {
  it('is emitted on a hit only when the compiler reported one', () => {
    const env = shapeUsage([hit('/r/a.ts', 1, { kind: 'class' }), hit('/r/a.ts', 9)], { rel });
    expect(env.results['a.ts']![0]).toMatchObject({ kind: 'class' });
    expect(env.results['a.ts']![1]).not.toHaveProperty('kind');
  });
});

describe('capHits under a junction/symlink root', () => {
  it('orders a hit spelled through the link target as in-root, ahead of the cap', () => {
    const tmp = realpathSync.native(mkdtempSync(join(tmpdir(), 'tsc-mcp-cap-')));
    try {
      mkdirSync(join(tmp, 'real'));
      symlinkSync(join(tmp, 'real'), join(tmp, 'link'), 'junction');
      const h = (file: string) => ({ file: file.split(sep).join('/'), start: 0, length: 1, line: 1, character: 1, text: 'x', src: 'x' });
      const inside = h(join(tmp, 'real', 'a.ts'));
      const outside = h(join(tmp, 'aaa', 'x.d.ts'));
      expect(capHits([outside, inside], 1, join(tmp, 'link')).items.map((i) => i.file)).toEqual([inside.file]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

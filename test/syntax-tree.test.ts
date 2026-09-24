import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Supervisor, WorkerRemoteError } from '../src/host/supervisor.js';
import { LineIndex } from '../src/core/position.js';
import { at } from './helpers/at.js';

const flatTsconfig = resolve('test/fixtures/flat/tsconfig.json');
const flatIdx = resolve('test/fixtures/flat/src/index.ts');
const oopTsconfig = resolve('test/fixtures/oop/tsconfig.json');
const use = resolve('test/fixtures/oop/src/use.ts');
const view = resolve('test/fixtures/oop/src/view.tsx');

let sup: Supervisor;
afterEach(() => sup?.killAll());

type Node = { kind: string; line: number; endLine: number; text?: string; more?: number; children?: Node[] };
type Tree = { tree: Node; nodes: number; truncated?: true };
async function tree(tsconfig: string, extra: Record<string, unknown>): Promise<Tree> {
  sup = new Supervisor();
  await sup.spawn('ws_1', tsconfig);
  return (await sup.request('ws_1', { kind: 'syntaxTree', ...extra })) as Tree;
}
const kinds = (n: Node | undefined) => (n?.children ?? []).map((c) => c.kind);
const walk = (n: Node, out: Node[] = []): Node[] => {
  out.push(n);
  for (const c of n.children ?? []) walk(c, out);
  return out;
};

describe('syntaxTree', () => {
  it('the root is the SourceFile and its children are the top-level statements', async () => {
    const r = await tree(flatTsconfig, { file: flatIdx });
    expect(r.tree.kind).toBe('SourceFile');
    expect(kinds(r.tree)).toEqual(expect.arrayContaining(['FunctionDeclaration', 'VariableStatement']));
    expect(r.tree).toMatchObject({ line: 1 });
  });

  it('depth bounds the tree: 0 is the root alone, 1 has no grandchildren', async () => {
    const d0 = await tree(flatTsconfig, { file: flatIdx, depth: 0 });
    expect(d0.tree.children).toBeUndefined();
    expect(d0.nodes).toBe(1);
    const d1 = await tree(flatTsconfig, { file: flatIdx, depth: 1 });
    expect(d1.tree.children!.every((c) => c.children === undefined)).toBe(true);
  });

  it('depth-omitted children are counted on their parent, never silently dropped', async () => {
    const d0 = await tree(flatTsconfig, { file: flatIdx, depth: 0 });
    // top-level: FunctionDeclaration, VariableStatement (the zero-width EndOfFileToken is not in any region)
    expect(d0.tree.more).toBe(2);
    const d1 = await tree(flatTsconfig, { file: flatIdx, depth: 1 });
    const fn = d1.tree.children!.find((c) => c.kind === 'FunctionDeclaration')!;
    expect(fn.more).toBeGreaterThan(0);
    expect(d1.tree.more).toBeUndefined(); // every child of the root is shown
  });

  it('a line region keeps only the statements that overlap it', async () => {
    const r = await tree(flatTsconfig, { file: flatIdx, line: 4 });
    expect(kinds(r.tree)).toEqual(['VariableStatement']);
  });

  it('cap bounds the node count and says so, counting what was left out on the parent', async () => {
    const r = await tree(flatTsconfig, { file: flatIdx, cap: 3 });
    expect(r.nodes).toBe(3);
    expect(r.truncated).toBe(true);
    const shown = walk(r.tree);
    expect(shown.some((n) => (n.more ?? 0) > 0)).toBe(true);
  });

  it('names kinds canonically: an assignment operator is EqualsToken, never FirstAssignment', async () => {
    const line = at(use, 'name').line; // `b.name = 'renamed';`
    const r = await tree(oopTsconfig, { file: use, line, depth: 8 });
    const all = walk(r.tree).map((n) => n.kind);
    expect(all).toContain('EqualsToken');
    expect(all).not.toContain('FirstAssignment');
  });

  it('identifiers carry their text so a node can be re-addressed', async () => {
    const line = at(use, 'name').line;
    const r = await tree(oopTsconfig, { file: use, line, depth: 8 });
    expect(walk(r.tree).find((n) => n.kind === 'Identifier' && n.text === 'b')).toBeDefined();
  });

  it('a blank line between statements is an honest root with no statements, not a crash or a wrong node', async () => {
    const text = readFileSync(use, 'utf8');
    const blank = [...Array(new LineIndex(text).lineCount).keys()].map((i) => i + 1).find((l) => new LineIndex(text).lineText(l).trim() === '')!;
    const r = await tree(oopTsconfig, { file: use, line: blank });
    expect(r.tree.kind).toBe('SourceFile');
    expect(r.tree.children).toBeUndefined();
    expect(r.nodes).toBe(1);
  });

  it('a line inside a function body but off any statement shows the enclosing nodes only', async () => {
    // line 7 of use.ts is the closing brace of `use()`: the function overlaps it, its body statements do not
    const r = await tree(oopTsconfig, { file: use, line: 7, depth: 6 });
    const fn = r.tree.children!.find((c) => c.kind === 'FunctionDeclaration')!;
    expect(fn).toBeDefined();
    expect(walk(fn).some((n) => n.kind === 'ExpressionStatement')).toBe(false);
  });

  it('a comment-only line yields an honest tree (the pragma line of view.tsx is not any statement)', async () => {
    const r = await tree(oopTsconfig, { file: view, line: 1 });
    expect(r.tree.kind).toBe('SourceFile');
    expect(r.nodes).toBeGreaterThanOrEqual(1);
    for (const n of walk(r.tree)) expect(n.line).toBeGreaterThanOrEqual(1);
  });

  it('the empty last line (after the final newline) is answered with the root alone', async () => {
    const lines = new LineIndex(readFileSync(use, 'utf8')).lineCount;
    const r = await tree(oopTsconfig, { file: use, line: lines });
    expect(r.tree.kind).toBe('SourceFile');
    expect(r.tree.children).toBeUndefined();
    expect(r.nodes).toBe(1);
  });

  it('a line beyond the file is LineOutOfRange', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flatTsconfig);
    const err = (await sup.request('ws_1', { kind: 'syntaxTree', file: flatIdx, line: 999 }).catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('LineOutOfRange');
  });

  it('an out-of-range depth or cap, or an endLine without a line, is an InvalidArgument', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flatTsconfig);
    for (const bad of [{ depth: -1 }, { depth: 99 }, { cap: 0 }, { endLine: 2 }, { line: 3, endLine: 2 }]) {
      const err = (await sup.request('ws_1', { kind: 'syntaxTree', file: flatIdx, ...bad }).catch((e: unknown) => e)) as WorkerRemoteError;
      expect(err.code, JSON.stringify(bad)).toBe('InvalidArgument');
    }
  });
});

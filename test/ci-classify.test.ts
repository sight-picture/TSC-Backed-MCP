import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gitBash, scratchEnv, scratchGit } from './helpers/scratch-git.js';

// The `changes` job's classifier decides whether CI skips the test matrix, so a wrong `false` merges
// untested code. These run the step's real `run:` block against real commits.
function classifyScript(): string {
  const lines = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8').split(/\r?\n/);
  const step = lines.findIndex((l) => l.trim() === '- id: classify');
  const run = lines.findIndex((l, i) => i > step && l.trim() === 'run: |');
  if (step < 0 || run < 0) throw new Error('ci.yml: classify step with a `run: |` block not found');
  const indent = lines[run]!.search(/\S/);
  const body: string[] = [];
  for (const line of lines.slice(run + 1)) {
    if (line.trim() !== '' && line.search(/\S/) <= indent) break;
    body.push(line);
  }
  return body.join('\n');
}

type Tree = Record<string, string>;
let dir: string;
let bash: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'tsc-mcp-classify-'));
  scratchGit(dir, ['init', '-q']);
  bash = gitBash();
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// Trees are written with `git mktree`, not through the index or a work tree: Git for Windows
// silently drops names such as `::a.md` from the index, yet CI's Linux runner receives them.
function writeTree(tree: Tree): string {
  const records: string[] = [];
  const subtrees: Record<string, Tree> = {};
  for (const [path, content] of Object.entries(tree)) {
    const slash = path.indexOf('/');
    if (slash < 0) records.push(`100644 blob ${scratchGit(dir, ['hash-object', '-w', '--stdin'], content)}\t${path}\0`);
    else (subtrees[path.slice(0, slash)] ??= {})[path.slice(slash + 1)] = content;
  }
  for (const [name, sub] of Object.entries(subtrees)) records.push(`040000 tree ${writeTree(sub)}\t${name}\0`);
  return scratchGit(dir, ['mktree', '-z'], records.join(''));
}

function commit(tree: Tree, parent?: string): string {
  return scratchGit(dir, ['commit-tree', writeTree(tree), '-m', 'c', ...(parent ? ['-p', parent] : [])]);
}

function classify(event: 'pull_request' | 'workflow_dispatch', base: string, head: string, prelude = ''): { code: string; stdout: string } {
  const script = join(dir, 'classify.sh');
  const output = join(dir, 'github-output');
  writeFileSync(script, `${prelude}\n${classifyScript()}\n`);
  writeFileSync(output, '');
  // `bash -e` is how Actions runs a `run:` block that names no shell.
  const res = spawnSync(bash, ['-e', 'classify.sh'], {
    cwd: dir,
    env: scratchEnv({ EVENT: event, PR_BASE: base, PR_HEAD: head, GITHUB_OUTPUT: output.replace(/\\/g, '/') }),
    encoding: 'utf8',
    timeout: 20_000,
  });
  expect(res.status, res.stderr).toBe(0);
  const written = readFileSync(output, 'utf8');
  const code = /^code=(true|false)\n$/.exec(written)?.[1];
  expect(code, `GITHUB_OUTPUT: ${JSON.stringify(written)}`).toBeDefined();
  return { code: code!, stdout: res.stdout };
}

const BASE: Tree = { 'README.md': 'readme\n', 'src/a.ts': 'export const a = 1;\n' };
// The head is a child of the base, as a PR head is: `base...head` needs a merge base.
function diffOf(head: Tree): { code: string; stdout: string } {
  const base = commit(BASE);
  return classify('pull_request', base, commit(head, base));
}
const changed = (extra: Tree): string => diffOf({ ...BASE, ...extra }).code;

describe('ci.yml classify step', () => {
  it.each([
    'README.md',
    'ai_docs/plan.txt',
    'docs/guide-é.md',
    'ai_docs/é.txt',
    'docs/two words.md',
    'docs/say "hi".md',
    'docs/tab\there.md',
    'docs/back\\slash.md',
    'docs/line\nbreak.md',
  ])('docs-only: %j skips the matrix', (path) => {
    expect(changed({ [path]: 'new\n' })).toBe('false');
  });

  it.each([
    'src/é.ts',
    'ai_docs.ts',
    'src/ai_docs/x.ts',
    'docs/guide.md.ts',
    'docs/GUIDE.MD',
    'src/x.md\nb.ts',
  ])('code: %j runs the matrix', (path) => {
    expect(changed({ [path]: 'new\n' })).toBe('true');
  });

  it('a mixed docs and code change runs the matrix', () => {
    expect(changed({ 'docs/guide-é.md': 'new\n', 'src/b.ts': 'export {};\n' })).toBe('true');
  });

  it('a deleted source file runs the matrix', () => {
    expect(diffOf({ 'README.md': 'readme\n' }).code).toBe('true');
  });

  it.each(['ai_docs/a.ts', 'docs/a.md'])('moving a source file to %s runs the matrix', (to) => {
    expect(diffOf({ 'README.md': 'readme\n', [to]: BASE['src/a.ts']! }).code).toBe('true');
  });

  it('moving a Markdown file to a source name runs the matrix', () => {
    expect(diffOf({ 'src/a.ts': BASE['src/a.ts']!, 'src/readme.ts': 'readme\n' }).code).toBe('true');
  });

  it('dispatch runs the matrix without calling git', () => {
    const result = classify('workflow_dispatch', '', '', 'git() { touch git-called; return 128; }');
    expect(result.code).toBe('true');
    expect(existsSync(join(dir, 'git-called'))).toBe(false);
  });

  it('an empty diff, an unknown commit or a missing base runs the matrix', () => {
    const head = commit(BASE);
    expect(classify('pull_request', head, head).code).toBe('true');
    expect(classify('pull_request', '0'.repeat(40), head).code).toBe('true');
    expect(classify('pull_request', '', head).code).toBe('true');
  });

  it('a diff that fails after printing a docs path runs the matrix', () => {
    const head = commit(BASE);
    expect(classify('pull_request', head, head, "git() { printf 'README.md\\0'; return 128; }").code).toBe('true');
  });

  it('no file name can start a log line with a workflow command', () => {
    const tree = { ...BASE, '::warning::x.md': 'a\n', 'docs/a\n::stop-commands::t.md': 'b\n' };
    const { stdout } = diffOf(tree);
    expect(stdout).toContain('warning');
    expect(stdout).toContain('stop-commands');
    expect(stdout.split('\n').filter((l) => l.trimStart().startsWith('::'))).toEqual([]);
  });
});

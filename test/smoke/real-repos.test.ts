import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Supervisor } from '../../src/host/supervisor.js';
import { normalizePath } from '../../src/core/paths.js';

// Layer 4: READ-ONLY smoke against the real target repos. It loads each workspace with that repo's
// own TypeScript, walks the resolved projects and asks real questions of the compiler — and proves
// it changed nothing (git status identical before and after).
//
// dbhub is absent by design: its local checkout was removed 2026-09-21 and must be re-cloned
// before it can be a target (see the spec's Target repos table).
const REPOS = [
  { name: 'TradeWise', tsconfig: 'C:/Code-Repo/TradeWise/frontend/tsconfig.json', solution: false },
  { name: 'DotNet-Firewall-Analyzer', tsconfig: 'C:/Code-Repo/DotNet-Firewall-Analyzer/client/tsconfig.json', solution: true },
  { name: 'DotNet-Network-Documentation', tsconfig: 'C:/Code-Repo/DotNet-Network-Documentation/frontend/tsconfig.json', solution: true },
  { name: 'IT-Chat-Bot', tsconfig: 'C:/Code-Repo/IT-Chat-Bot/src/web/tsconfig.json', solution: false },
] as const;

// These repos live on the maintainer's machine. A missing one is a loud failure, not a silent skip
// (a smoke test that skips proves nothing); opt out explicitly when running elsewhere.
const ALLOW_MISSING = process.env.TSC_MCP_SMOKE_ALLOW_MISSING === '1';

function gitStatus(dir: string): string {
  return execFileSync('git', ['-C', dir, 'status', '--porcelain=v1', '--untracked-files=all'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

type Sym = { name: string; kind: string; start: number };

describe.each(REPOS)('$name', ({ tsconfig, solution }) => {
  const present = existsSync(tsconfig);
  const dir = dirname(tsconfig);
  let sup: Supervisor;
  let statusBefore = '';
  let version = '';
  let projects: { path: string; fileCount: number }[] = [];

  beforeAll(async () => {
    if (!present) {
      if (ALLOW_MISSING) return;
      throw new Error(`${tsconfig} not found (set TSC_MCP_SMOKE_ALLOW_MISSING=1 to skip repos absent from this machine)`);
    }
    statusBefore = gitStatus(dir);
    sup = new Supervisor();
    version = (await sup.spawn('ws_1', tsconfig)).version;
    projects = ((await sup.request('ws_1', { kind: 'projects' })) as { projects: typeof projects }).projects;
  }, 120_000);

  afterAll(() => sup?.killAll());

  it.runIf(present)('loads with the repo\u2019s own supported TypeScript', () => {
    expect(version).toMatch(/^(5\.(?:[6-9]|\d{2,})|6)\./);
    expect(version.startsWith('7.')).toBe(false);
  });

  it.runIf(present)('resolves to file-bearing projects (a solution root expands to its referenced leaves)', () => {
    expect(projects.length).toBeGreaterThan(0);
    expect(projects.every((p) => p.fileCount > 0)).toBe(true);
    if (solution) {
      // Real solution-style input: the root has `files: []` + references, so ONLY leaves may appear.
      expect(projects.some((p) => /tsconfig\.(app|node)\.json$/.test(p.path))).toBe(true);
      expect(projects.map((p) => normalizePath(p.path))).not.toContain(normalizePath(tsconfig));
    }
  });

  it.runIf(present)('answers document_symbols and find_references on real source (read-only)', async () => {
    // Ask the worker which files its first projects own by probing symbols of real files.
    const owned: string[] = [];
    for (const p of projects) {
      const { readdirSync, statSync } = await import('node:fs');
      const root = dirname(p.path);
      const src = resolve(root, 'src');
      const walk = (d: string, out: string[]): void => {
        for (const e of readdirSync(d)) {
          if (e === 'node_modules' || e.startsWith('.')) continue;
          const f = resolve(d, e);
          if (statSync(f).isDirectory()) walk(f, out);
          else if (/\.(ts|tsx)$/.test(e) && !e.endsWith('.d.ts') && !/\.(test|spec)\./.test(e)) out.push(normalizePath(f));
          if (out.length >= 60) return;
        }
      };
      if (existsSync(src)) walk(src, owned);
      if (owned.length >= 60) break;
    }
    expect(owned.length, 'no candidate source files found under the resolved projects').toBeGreaterThan(0);

    let answered = 0;
    let withSymbol: { file: string; sym: Sym } | undefined;
    for (const file of owned) {
      let r: { symbols: Sym[] };
      try {
        r = (await sup.request('ws_1', { kind: 'documentSymbols', file })) as { symbols: Sym[] };
      } catch (e) {
        // A source file the resolved config does not include is a legitimate "no owner" answer;
        // anything else is a real failure.
        if (/No registered project owns/.test(String(e))) continue;
        throw e;
      }
      answered++;
      if (!withSymbol && r.symbols.length > 0) withSymbol = { file, sym: r.symbols[0]! };
      if (withSymbol && answered >= 5) break;
    }
    expect(answered, 'the compiler answered for at least one real owned file').toBeGreaterThan(0);
    expect(withSymbol, 'at least one real file exposes a top-level symbol').toBeDefined();

    const refs = (await sup.request('ws_1', {
      kind: 'findReferences',
      file: withSymbol!.file,
      position: withSymbol!.sym.start,
    })) as { total: number; truncated: boolean; items: unknown[]; projects: string[] };
    // The declaration is always one of its own references.
    expect(refs.total).toBeGreaterThanOrEqual(1);
    expect(refs.items.length).toBeLessThanOrEqual(refs.total);
    expect(refs.projects.length).toBeGreaterThanOrEqual(1);
    for (const p of refs.projects) expect(projects.map((q) => normalizePath(q.path))).toContain(normalizePath(p));
  }, 120_000);

  it.runIf(present)('left the repository byte-for-byte untouched (git status identical)', () => {
    expect(gitStatus(dir)).toBe(statusBefore);
  });
});

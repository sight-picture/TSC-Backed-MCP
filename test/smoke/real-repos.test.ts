import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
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
type Hit = { file: string; start: number; line: number; text: string };

// Common type-name fragments: symbol_search needs a query, and one of these finds a declared
// interface or class in any real frontend. The first query that yields candidates wins.
const TYPE_QUERIES = ['Props', 'Service', 'State', 'Config', 'Options', 'Error', 'e'] as const;
// Candidates probed with find_implementations before settling for a verified-empty answer.
const MAX_CANDIDATES = 15;

// True when the reference at `start` sits in a CLASS heritage clause (`class X extends <ref>` or
// `class X implements A, <ref>`) at type-argument depth 0 — the uses find_implementations must report.
// A `<T extends ref>` constraint is at depth > 0 and is not heritage.
function inClassHeritage(text: string, start: number): boolean {
  const before = text.slice(Math.max(0, start - 2000), start);
  const stmt = before.slice(Math.max(before.lastIndexOf('{'), before.lastIndexOf('}'), before.lastIndexOf(';')) + 1);
  const cls = stmt.search(/\bclass\b/);
  if (cls < 0) return false;
  let depth = 0;
  let heritage = false;
  for (const m of stmt.slice(cls).matchAll(/[<>]|\b(?:extends|implements)\b/g)) {
    if (m[0] === '<') depth++;
    else if (m[0] === '>') depth = Math.max(0, depth - 1);
    else if (depth === 0) heritage = true;
  }
  return heritage && depth === 0;
}

// The verified-empty branch below is only as strong as this detector, so pin it on known shapes
// (runs without the real repos).
describe('inClassHeritage', () => {
  const at = (src: string, ref: string): boolean => {
    const i = src.indexOf(ref);
    if (i < 0) throw new Error(`${ref} not in ${src}`);
    return inClassHeritage(src, i);
  };
  it('finds a reference in a class extends/implements clause', () => {
    expect(at('export class A extends Base {}', 'Base')).toBe(true);
    expect(at('class A extends B<T> implements I, J {}', 'J')).toBe(true);
    expect(at('const A = class implements I {}', 'I')).toBe(true);
  });
  it('ignores type arguments, constraints, other statements and non-class heritage', () => {
    expect(at('class E extends Component<Props, State> {}', 'Props')).toBe(false);
    expect(at('class A<T extends I> {}', 'I')).toBe(false);
    expect(at('class A extends B {}\nconst x: I = y;', 'I')).toBe(false);
    expect(at('interface J extends I {}', 'I')).toBe(false);
    expect(at('export interface I { a: number }', 'I')).toBe(false);
  });
});

function sourceText(file: string): string {
  // offsets are the compiler's, which never counts a BOM
  const text = readFileSync(file, 'utf8');
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

describe.each(REPOS)('$name', ({ tsconfig, solution }) => {
  const present = existsSync(tsconfig);
  const dir = dirname(tsconfig);
  let sup: Supervisor;
  let statusBefore = '';
  let version = '';
  let projects: { path: string; fileCount: number }[] = [];
  let probe: { file: string; sym: Sym } | undefined;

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
    probe = withSymbol;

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

  it.runIf(present)('answers symbol_search and find_implementations on real source (read-only)', async () => {
    expect(probe, 'the previous test found a real symbol').toBeDefined();
    const { file, sym } = probe!;

    // symbol_search: a real declaration is findable by its own name, in the file it lives in. The cap is
    // generous so a popular name cannot push the probe out of the (exact-matches-first) result list.
    const found = (await sup.request('ws_1', { kind: 'symbolSearch', query: sym.name, cap: 1000 })) as {
      items: { name: string; file: string; start: number }[];
      total: number;
    };
    expect(found.total).toBeGreaterThanOrEqual(1);
    expect(found.items.length).toBeLessThanOrEqual(found.total);
    expect(
      found.items.some((i) => i.name === sym.name && normalizePath(i.file) === normalizePath(file)),
      `${sym.name} is found in ${file}`,
    ).toBe(true);

    // find_implementations on a real interface/class that symbol_search discovered. The answer must be
    // non-empty, or — for every candidate that answered empty — VERIFIED empty: none of its references
    // sits in a class `extends`/`implements` clause. An unverified empty answer is never accepted.
    type Found = { items: (Hit & { name: string; kind: string })[]; total: number };
    let candidates: Found['items'] = [];
    for (const query of TYPE_QUERIES) {
      const r = (await sup.request('ws_1', { kind: 'symbolSearch', query, kinds: ['interface', 'class'], cap: 200 })) as Found;
      expect(r.items.every((i) => i.kind === 'interface' || i.kind === 'class')).toBe(true);
      // an addressable name (not `default`) declared in the repo's own source
      candidates = r.items.filter(
        (i) => /^[A-Za-z_$][\w$]*$/.test(i.name) && i.name !== 'default' && !/[\\/]node_modules[\\/]/.test(i.file),
      );
      if (candidates.length > 0) break;
    }
    expect(candidates.length, 'symbol_search found a real interface or class').toBeGreaterThan(0);

    let implemented: { name: string; total: number } | undefined;
    const verifiedEmpty: string[] = [];
    for (const c of candidates.slice(0, MAX_CANDIDATES)) {
      const at = { file: c.file, line: c.line, text: c.name };
      const impls = (await sup.request('ws_1', { kind: 'findImplementations', ...at, cap: 1000 })) as {
        items: Hit[];
        total: number;
      };
      expect(impls.items.length).toBeLessThanOrEqual(impls.total);
      // the queried declaration is never its own implementation
      expect(impls.items.some((i) => normalizePath(i.file) === normalizePath(c.file) && i.line === c.line)).toBe(false);
      if (impls.total > 0) {
        implemented = { name: c.name, total: impls.total };
        break;
      }
      const refs = (await sup.request('ws_1', { kind: 'findReferences', ...at, cap: 5000 })) as {
        items: Hit[];
        total: number;
        truncated: boolean;
      };
      // an empty answer is verified only by inspecting EVERY reference; a truncated list proves nothing
      if (refs.truncated) continue;
      expect(refs.total, `${c.name}: the declaration references itself`).toBeGreaterThanOrEqual(1);
      const texts = new Map<string, string>();
      for (const h of refs.items) {
        const key = normalizePath(h.file);
        if (!texts.has(key)) texts.set(key, sourceText(h.file));
        expect(inClassHeritage(texts.get(key)!, h.start), `${c.name} is extended/implemented at ${h.file}:${h.line}`).toBe(false);
      }
      verifiedEmpty.push(c.name);
    }
    expect(implemented !== undefined || verifiedEmpty.length > 0, 'at least one candidate got a verified answer').toBe(true);
  }, 300_000);

  it.runIf(present)('answers project_diagnostics over the whole workspace (read-only)', async () => {
    // project_diagnostics with no `files`: every owned file of every healthy project. The count is the
    // repo's own business (usually 0), so consistency is asserted rather than a number.
    const diag = (await sup.request('ws_1', { kind: 'projectDiagnostics', cap: 1000 })) as {
      items: { file: string; code: number; severity: string }[];
      total: number;
      summary: { total: number; bySeverity: Record<string, number>; byCode: { code: number; count: number }[] };
      unchecked?: string[];
      failed?: unknown[];
    };
    expect(Number.isInteger(diag.total) && diag.total >= 0, 'total is a non-negative integer').toBe(true);
    expect(diag.failed, 'a healthy repo reports no failed project').toBeUndefined();
    expect(diag.unchecked, 'every owned file has a source, so every one was checked').toBeUndefined();
    expect(diag.summary.total).toBe(diag.total);
    expect(Object.values(diag.summary.bySeverity).reduce((a, b) => a + b, 0)).toBe(diag.total);
    expect(diag.items.length).toBeLessThanOrEqual(diag.total);
    const codeSum = diag.summary.byCode.reduce((a, c) => a + c.count, 0);
    // byCode lists only the top codes: it can fall short of total only when it was cut
    if (diag.summary.byCode.length < 20) expect(codeSum).toBe(diag.total);
    else expect(codeSum).toBeLessThanOrEqual(diag.total);

    // filesChecked proves the whole-workspace pass was not vacuous. project_diagnostics does not
    // report it; workspace_diagnostics runs the same per-file pass over the same healthy projects
    // and does. Its diagnostic set is a superset of the owner-only one (each project's view of
    // every file it lists, deduped), so its total bounds project_diagnostics' total from above.
    const ws = (await sup.request('ws_1', { kind: 'workspaceDiagnostics' })) as {
      summary: { total: number };
      filesChecked: number;
      projects: number;
      unchecked?: number;
      failed?: unknown[];
    };
    expect(ws.failed).toBeUndefined();
    expect(ws.unchecked).toBeUndefined();
    expect(ws.projects).toBe(projects.length);
    expect(ws.filesChecked, 'the whole-workspace pass checked real files').toBeGreaterThan(0);
    expect(ws.filesChecked).toBeLessThanOrEqual(projects.reduce((a, p) => a + p.fileCount, 0));
    expect(ws.summary.total).toBeGreaterThanOrEqual(diag.total);
  }, 600_000);

  it.runIf(present)('left the repository byte-for-byte untouched (git status identical)', () => {
    expect(gitStatus(dir)).toBe(statusBefore);
  });
});

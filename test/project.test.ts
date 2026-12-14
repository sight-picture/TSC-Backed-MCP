import { describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { resolveTypeScript } from '../src/compiler/resolve-typescript.js';
import { buildProjects } from '../src/compiler/project.js';
import type { TsSourceFile } from '../src/compiler/ts-types.js';
import { pathKey } from '../src/core/paths.js';

const fixtures = resolve('test/fixtures');
// Each fixture resolves its TypeScript from test/fixtures/node_modules (5.9.3).
const tsFor = (dir: string) => resolveTypeScript(dir).ts;

// `redirectInfo` is compiler-internal: set on a SourceFile that stands in for a byte-identical package copy.
type Redirectable = TsSourceFile & { redirectInfo?: unknown };

describe('buildProjects / readConfigWith', () => {
  it('fileNames come from the config (include/files), NOT from what the program pulls in via imports', () => {
    const dir = resolve(fixtures, 'imports');
    const projects = buildProjects(tsFor(dir), resolve(dir, 'tsconfig.json'));
    expect(projects).toHaveLength(1);
    const keys = projects[0]!.node.fileNames.map(pathKey);
    expect(keys).toContain(pathKey(resolve(dir, 'src/main.ts')));
    // lib/util.ts is imported by main.ts and so is IN the program, but it is not a
    // config root: it must be absent from fileNames or transitive imports would
    // count as ownership (the load-bearing routing rule).
    expect(keys).not.toContain(pathKey(resolve(dir, 'lib/util.ts')));
    const program = projects[0]!.getProgram();
    const inProgram = program.getSourceFiles().map((s: { fileName: string }) => pathKey(s.fileName));
    expect(inProgram).toContain(pathKey(resolve(dir, 'lib/util.ts')));
  });

  it('solution-style root resolves to its referenced leaf projects only', () => {
    const dir = resolve(fixtures, 'solution');
    const projects = buildProjects(tsFor(dir), resolve(dir, 'tsconfig.json'));
    const paths = projects.map((p) => pathKey(p.node.path)).sort();
    expect(paths).toEqual(
      [pathKey(resolve(dir, 'tsconfig.app.json')), pathKey(resolve(dir, 'tsconfig.node.json'))].sort(),
    );
  });

  it('resolves an @/* path alias declared in compilerOptions.paths (shape used by two real target repos)', () => {
    const dir = resolve(fixtures, 'solution');
    const ts = tsFor(dir);
    const app = buildProjects(ts, resolve(dir, 'tsconfig.json')).find((p) => p.node.path.endsWith('tsconfig.app.json'))!;
    const file = resolve(dir, 'src/aliased.ts');
    const diags = app.getLanguageService().getSemanticDiagnostics(file);
    // 2307 = "Cannot find module"; alias resolution failing would produce it.
    expect(diags.map((d: { code: number }) => d.code)).not.toContain(2307);
    // and the aliased import really bound to app.ts's export (type-checks as string):
    expect(diags).toHaveLength(0);
  });

  it('the alias test can fail: without the paths mapping the same import is unresolved (2307)', () => {
    const dir = resolve(fixtures, 'solution');
    const ts = tsFor(dir);
    const app = buildProjects(ts, resolve(dir, 'tsconfig.json')).find((p) => p.node.path.endsWith('tsconfig.app.json'))!;
    // Rebuild the host with `paths` stripped from the options.
    const stripped = new (app.constructor as new (t: unknown, n: unknown) => typeof app)(ts, {
      ...app.node,
      options: { ...(app.node.options as object), paths: undefined },
    });
    const diags = stripped.getLanguageService().getSemanticDiagnostics(resolve(dir, 'src/aliased.ts'));
    expect(diags.map((d: { code: number }) => d.code)).toContain(2307);
  });

  it('getProgram() is the LanguageService program, not a second one (no double type-check, no staleness)', () => {
    const dir = resolve(fixtures, 'imports');
    const [p] = buildProjects(tsFor(dir), resolve(dir, 'tsconfig.json'));
    expect(p!.getProgram()).toBe(p!.getLanguageService().getProgram());
  });

  it('reuses the program across calls when TypeScript dedupes identical package copies into a redirect', () => {
    // Two byte-identical copies of dup@1.0.0 under different nested node_modules, installed
    // at different times (different mtimes). TS keeps ONE SourceFile and a redirect for the
    // other; an mtime-based script version never matched the redirect and rebuilt every call.
    const dir = mkdtempSync(join(tmpdir(), 'redirect-'));
    try {
      const write = (rel: string, text: string, mtime?: number) => {
        const p = join(dir, rel);
        mkdirSync(dirname(p), { recursive: true });
        writeFileSync(p, text);
        if (mtime !== undefined) utimesSync(p, new Date(mtime), new Date(mtime));
      };
      write('tsconfig.json', JSON.stringify({ compilerOptions: { strict: true, noEmit: true, types: [] }, files: ['main.ts'] }));
      write('main.ts', "import { A } from 'a';\nimport { B } from 'b';\nexport const x: number = A + B;\n");
      for (const [pkg, mtime] of [['a', 1_600_000_000_000], ['b', 1_700_000_000_000]] as const) {
        write(`node_modules/${pkg}/package.json`, JSON.stringify({ name: pkg, version: '1.0.0', types: 'index.d.ts' }));
        write(`node_modules/${pkg}/index.d.ts`, `import { N } from 'dup';\nexport declare const ${pkg.toUpperCase()}: N;\n`);
        write(`node_modules/${pkg}/node_modules/dup/package.json`, JSON.stringify({ name: 'dup', version: '1.0.0', types: 'index.d.ts' }), mtime);
        write(`node_modules/${pkg}/node_modules/dup/index.d.ts`, 'export type N = number;\n', mtime);
      }
      const [p] = buildProjects(tsFor(fixtures), join(dir, 'tsconfig.json'));
      const first = p!.getProgram();
      // Precondition: the fixture really produced a deduplicated redirect.
      const dupB = first.getSourceFile(join(dir, 'node_modules/b/node_modules/dup/index.d.ts'));
      const dupA = first.getSourceFile(join(dir, 'node_modules/a/node_modules/dup/index.d.ts'));
      expect(dupA).toBeDefined();
      expect(dupB).toBeDefined();
      expect(Boolean((dupA as Redirectable).redirectInfo) !== Boolean((dupB as Redirectable).redirectInfo)).toBe(true); // exactly one copy is a redirect
      expect(p!.getProgram()).toBe(first);
      expect(p!.getProgram()).toBe(first);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a syntax/config error in the tsconfig is an attributable error, not a silent empty project', () => {
    const dir = resolve(fixtures, 'imports');
    expect(() => buildProjects(tsFor(dir), resolve(dir, 'does-not-exist.json'))).toThrowError(/does-not-exist|Cannot read file/i);
  });
});

describe('ProjectHost eviction', () => {
  it('evict() disposes the LanguageService, keeps script versions, and the next use re-materializes', () => {
    const dir = resolve(fixtures, 'imports');
    const [p] = buildProjects(tsFor(dir), resolve(dir, 'tsconfig.json'));
    const main = resolve(dir, 'src/main.ts');
    expect(p!.materialized).toBe(false);
    expect(p!.lastUsed).toBe(0);
    expect(p!.evict()).toBe(false); // nothing held

    const ls = p!.getLanguageService();
    const dispose = vi.spyOn(ls, 'dispose');
    p!.versions.bump(main);
    const bumped = p!.versions.version(main);
    expect(p!.materialized).toBe(true);

    expect(p!.evict()).toBe(true);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(p!.materialized).toBe(false);
    expect(p!.versions.version(main)).toBe(bumped); // an invalidate bump survives eviction

    const fresh = p!.getLanguageService();
    expect(fresh).not.toBe(ls);
    expect(fresh.getProgram()!.getSourceFile(main)).toBeDefined();
  });

  it('lastUsed is a monotonic stamp across projects, advanced by getProgram/getLanguageService', () => {
    const dir = resolve(fixtures, 'solution');
    const [a, b] = buildProjects(tsFor(dir), resolve(dir, 'tsconfig.json'));
    a!.getProgram();
    b!.getProgram();
    expect(b!.lastUsed).toBeGreaterThan(a!.lastUsed);
    a!.getLanguageService();
    expect(a!.lastUsed).toBeGreaterThan(b!.lastUsed);
  });
});

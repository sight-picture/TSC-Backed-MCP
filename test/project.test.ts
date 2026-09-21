import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { resolveTypeScript } from '../src/compiler/resolve-typescript.js';
import { buildProjects } from '../src/compiler/project.js';
import { pathKey } from '../src/core/paths.js';

const fixtures = resolve('test/fixtures');
// Each fixture resolves its TypeScript from test/fixtures/node_modules (5.9.3).
const tsFor = (dir: string) => resolveTypeScript(dir).ts;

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

  it('a syntax/config error in the tsconfig is an attributable error, not a silent empty project', () => {
    const dir = resolve(fixtures, 'imports');
    expect(() => buildProjects(tsFor(dir), resolve(dir, 'does-not-exist.json'))).toThrowError(/does-not-exist|Cannot read file/i);
  });
});

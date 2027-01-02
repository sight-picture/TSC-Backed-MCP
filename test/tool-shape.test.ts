import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { resolve } from 'node:path';
import { _resetRealpathForTest, _setRealpathForTest, normalizePath } from '../src/core/paths.js';
import { Runtime } from '../src/host/runtime.js';
import { EditStore } from '../src/host/edit-store.js';
import { commitEdit, commitEditWithVerify, type ApplyDeps } from '../src/host/apply.js';
import { summarize } from '../src/core/diagnostics-summary.js';
import { hashContent } from '../src/core/hash.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { enclosingSymbolTool } from '../src/tools/enclosing-symbol.js';
import {
  callsResult,
  cohesionMetricsResult,
  complexityMetricsResult,
  couplingMetricsResult,
  diagnosticDetailsResult,
  diagnosticsResult,
  duplicatedCodeResult,
  enclosingSymbolResult,
  layerViolationsResult,
  moduleDependenciesResult,
  relativizer,
  symbolSearchResult,
  symbolsResult,
  typeCoverageResult,
  testReferencesResult,
  unusedImportsResult,
  unusedSymbolsResult,
  usageResult,
  workspaceDiagnosticsResult,
  writerResult,
  type RawDiagnosticDetails,
} from '../src/tools/shape.js';
import type { RawHit } from '../src/core/results.js';
import type { ModuleFact } from '../src/compiler/project.js';

const root = resolve('test/fixtures/flat');
const inside = normalizePath(resolve('test/fixtures/flat/src/index.ts'));
const outside = normalizePath(resolve('test/fixtures/solution/src/app.ts'));

it('groups both test projections safely under hostile keys and tracks both external endpoints', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tsc-reference-shape-'));
  try {
    for (const key of ['__proto__', 'constructor']) {
      const file = join(dir, key);
      writeFileSync(file, 'x');
      for (const endpoint of ['test', 'production'] as const) {
        const pair = endpoint === 'test' ? { test: file, production: outside } : { test: outside, production: file };
        const result = testReferencesResult({
          items: [{ ...pair, project: inside, kind: 'reference', symbol: 'x', start: 0, length: 1, text: 'x', line: 1, character: 1, src: 'x' }],
          total: 1, omitted: 0, truncated: false, cap: 100, failed: [], projects: [inside], incomplete: true, incompleteProjects: [inside],
        }, dir, endpoint);
        expect(Object.getPrototypeOf(result.results)).toBeNull();
        expect(result.results[key]).toMatchObject([endpoint === 'test' ? { production: outside } : { test: outside }]);
        expect(result.external).toEqual([outside, inside]);
        expect(result.incompleteProjects).toEqual([inside]);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const rawHit = (file: string): RawHit => ({ file, start: 0, length: 5, line: 1, character: 1, text: 'greet', src: 'x' });
const degraded = ['Write classification is unavailable.', 'Symbol kinds may be coarser.'];

describe('relativizer', () => {
  it('turns an in-root file into a workspace-relative /-separated path', () => {
    expect(relativizer(root)(inside)).toEqual({ path: 'src/index.ts', external: false });
  });

  it('keeps an out-of-root file absolute and flags it external', () => {
    expect(relativizer(root)(outside)).toEqual({ path: outside, external: true });
  });

  it('accepts a backslash spelling of the same file', () => {
    expect(relativizer(root)(inside.replace(/\//g, '\\')).path).toBe('src/index.ts');
  });
});

it('unusedSymbolsResult projects every graph address before collecting external paths', () => {
  const project = normalizePath(join(root, 'tsconfig.json'));
  const outsideConfig = normalizePath(resolve('test/fixtures/solution/tsconfig.json'));
  const manifest = normalizePath(join(root, 'package.json'));
  const result = unusedSymbolsResult({
    items: [], cap: 100, total: 0, omitted: 0, truncated: false, incomplete: true, projects: [project],
    roots: [{ project, source: outside, manifest, origin: 'package', role: 'public', field: 'main' }],
    coverage: [{ project, source: inside, target: outside, manifest, reason: 'missing-target' }],
    failed: [{ project: outsideConfig, code: 'InvalidTsconfig', message: 'broken' }], incompleteProjects: [project],
  }, root);
  expect(result).toMatchObject({
    roots: [{ project: 'tsconfig.json', source: outside, manifest: 'package.json' }],
    coverage: [{ project: 'tsconfig.json', source: 'src/index.ts', target: outside, manifest: 'package.json' }],
    failed: [{ project: outsideConfig }], incompleteProjects: ['tsconfig.json'], external: [outside, outsideConfig],
  });
});

describe('usageResult', () => {
  const raw = {
    items: [rawHit(inside), rawHit(outside)],
    total: 2,
    omitted: 0,
    truncated: false,
    at: { line: 1, character: 17 },
    projects: [normalizePath(resolve('test/fixtures/flat/tsconfig.json'))],
    failed: [{ project: normalizePath(resolve('test/fixtures/flat/tsconfig.c.json')), code: 'InvalidTsconfig', message: 'bad' }],
  };

  it('groups by relative path, lists external files, echoes `at`, and relativizes project paths', () => {
    const r = usageResult(raw, root);
    expect(Object.keys(r.results)).toEqual(['src/index.ts', outside]);
    expect(r.external).toEqual([outside]);
    expect(r.at).toEqual({ line: 1, character: 17 });
    expect(r.projects).toEqual(['tsconfig.json']);
    expect(r.failed![0]!.project).toBe('tsconfig.c.json');
  });

  it('flags a queried file that lies outside the workspace root, and only then', () => {
    expect(usageResult(raw, root, outside).queriedFileExternal).toBe(true);
    expect(usageResult(raw, root, inside)).not.toHaveProperty('queriedFileExternal');
  });

  it('a single-project answer (`project`) becomes a one-element `projects`', () => {
    const r = usageResult({ items: [rawHit(inside)], total: 1, omitted: 0, truncated: false, project: raw.projects[0]! }, root);
    expect(r.projects).toEqual(['tsconfig.json']);
  });

  it('passes through the degradation notes when supplied', () => {
    const withNotes = { ...raw, degraded };
    const withEmptyNotes = { ...raw, degraded: [] };
    expect(usageResult(raw, root)).not.toHaveProperty('degraded');
    expect(usageResult(withNotes, root)).toHaveProperty('degraded', degraded);
    expect(usageResult(withEmptyNotes, root)).toHaveProperty('degraded', []);
  });
});

describe('symbolsResult', () => {
  it('drops the internal offset and keeps line/text/occ, flagging an external queried file', () => {
    const r = symbolsResult(
      {
        symbols: [{ name: 'greet', kind: 'function', start: 16, line: 1, text: 'greet' }, { name: 'a', kind: 'const', start: 40, line: 2, text: 'a', occ: 2 }],
        importsOmitted: 1,
        total: 2,
        omitted: 0,
        truncated: false,
      },
      root,
      outside,
    );
    expect(r.symbols).toEqual([
      { name: 'greet', kind: 'function', line: 1, text: 'greet' },
      { name: 'a', kind: 'const', line: 2, text: 'a', occ: 2 },
    ]);
    expect(r).toMatchObject({ importsOmitted: 1, total: 2, queriedFileExternal: true });
  });

  it('passes through the degradation notes when supplied', () => {
    const raw = { symbols: [], importsOmitted: 0, total: 0, omitted: 0, truncated: false };
    const withNotes = { ...raw, degraded };
    expect(symbolsResult(raw, root)).not.toHaveProperty('degraded');
    expect(symbolsResult(withNotes, root)).toHaveProperty('degraded', degraded);
  });
});

describe('callsResult', () => {
  it('passes through the degradation notes at the top level when supplied', () => {
    const raw = {
      at: { line: 1, character: 17 },
      callers: { items: [rawHit(inside)], total: 1, omitted: 0, truncated: false },
      projects: [],
    };
    const withNotes = { ...raw, degraded };
    expect(callsResult(raw, root)).not.toHaveProperty('degraded');
    const result = callsResult(withNotes, root);
    expect(result).toHaveProperty('degraded', degraded);
    expect(result.callers).not.toHaveProperty('degraded');
  });
});

describe('symbolSearchResult', () => {
  it('passes through the degradation notes when supplied', () => {
    const raw = { items: [], total: 0, omitted: 0, truncated: false };
    const withNotes = { ...raw, degraded };
    expect(symbolSearchResult(raw, root)).not.toHaveProperty('degraded');
    expect(symbolSearchResult(withNotes, root)).toHaveProperty('degraded', degraded);
  });
});

const rawDiagnosticDetails = {
  file: inside,
  diagnostic: { line: 1, character: 17, code: 2552, severity: 'error', message: "Cannot find name 'gret'." },
  fixes: [{ fixName: 'spelling', description: "Change spelling to 'greet'" }],
};

describe('diagnosticDetailsResult', () => {
  it('passes through the degradation notes when supplied', () => {
    const withNotes = { ...rawDiagnosticDetails, degraded };
    expect(diagnosticDetailsResult(rawDiagnosticDetails, root)).not.toHaveProperty('degraded');
    expect(diagnosticDetailsResult(withNotes, root)).toHaveProperty('degraded', degraded);
  });

  it('preserves fix descriptions with and without a backend fix name', () => {
    const raw: RawDiagnosticDetails = {
      ...rawDiagnosticDetails,
      fixes: [...rawDiagnosticDetails.fixes, { description: "Change spelling to 'get'" }],
    };
    const { fixes } = diagnosticDetailsResult(raw, root);
    expect(fixes).toEqual([
      { fixName: 'spelling', description: "Change spelling to 'greet'" },
      { description: "Change spelling to 'get'" },
    ]);
    expect(fixes[1]).not.toHaveProperty('fixName');
  });
});

const rawEnclosingSymbol = {
  chain: [{ name: 'greet', kind: 'function', line: 1, endLine: 4 }],
  at: { line: 2, character: 3 },
};

describe('enclosingSymbolResult', () => {
  it('keeps the chain and position and omits unsupplied notes and flags', () => {
    expect(enclosingSymbolResult(rawEnclosingSymbol, root, inside)).toStrictEqual(rawEnclosingSymbol);
    expect(enclosingSymbolResult(rawEnclosingSymbol, root)).toStrictEqual(rawEnclosingSymbol);
  });

  it('passes through the notes and flags an external file', () => {
    const withNotes = { ...rawEnclosingSymbol, degraded };
    expect(enclosingSymbolResult(withNotes, root, outside)).toStrictEqual({
      ...withNotes,
      queriedFileExternal: true,
    });
  });
});

describe('enclosing_symbol', () => {
  it('returns the backend notes and flags an external query', async () => {
    const runtime = new Runtime(createApplyIo);
    const query = vi.spyOn(runtime, 'query').mockResolvedValue({
      result: { ...rawEnclosingSymbol, degraded },
      rootDir: root,
      file: outside,
    });
    const args = { file: outside, line: 2 };
    expect(await enclosingSymbolTool.run(runtime, args)).toEqual({
      ...rawEnclosingSymbol,
      queriedFileExternal: true,
      degraded,
    });
    expect(query).toHaveBeenCalledWith('enclosingSymbol', args);
  });
});

describe('writerResult', () => {
  const diag = (file: string, line: number) => ({ file, code: 2451, message: "Cannot redeclare block-scoped variable 'x'.", start: 35, line, character: 14 });

  it.each(['apply', 'verify clean', 'verify auto-revert'] as const)('renders the unchecked diagnostics warning after %s', async (mode) => {
    const checked = normalizePath(resolve(root, 'src/checked.ts'));
    const files: Record<string, string> = { [inside]: 'abc', [checked]: 'abc' };
    const store = new EditStore('ws_shape');
    store.stage({
      editId: 'shape-edit',
      workspaceId: 'ws_shape',
      fileChanges: [inside, checked].map((fileName) => ({ fileName, textChanges: [{ span: { start: 0, length: 1 }, newText: 'Z' }] })),
      diff: '',
      affectedFiles: [inside, checked],
      preconditions: { [inside]: hashContent('abc'), [checked]: hashContent('abc') },
      diagnosticsBefore: [diag(inside, 2)],
    });
    const autoRevert = mode === 'verify auto-revert';
    const deps: ApplyDeps = {
      workspaceId: 'ws_shape',
      store,
      io: {
        read: (file) => files[file]!,
        write: (file, content) => { files[file] = content; },
        isReadOnly: () => false,
      },
      supervisor: {
        request: async <T,>(_id: string, request: Record<string, unknown>): Promise<T> => (
          request.kind === 'diagnostics'
            ? { diagnostics: autoRevert ? [diag(checked, 4)] : [], unchecked: [inside] }
            : {}
        ) as T,
      },
    };
    const raw = await (mode === 'apply' ? commitEdit : commitEditWithVerify)(deps, 'shape-edit');
    const result = writerResult(raw, root);
    expect(result.files).toEqual(['src/index.ts', 'src/checked.ts']);
    expect(Object.values(files)).toEqual(autoRevert ? ['abc', 'abc'] : ['Zbc', 'Zbc']);
    if (autoRevert) {
      expect(result.reverted).toBe(true);
      expect(result).not.toHaveProperty('diagnosticsDelta');
      expect(result.addedDiagnostics).toEqual([{ file: 'src/checked.ts', line: 4, character: 14, code: 2451, message: diag(checked, 4).message }]);
    } else {
      expect(result.diagnosticsDelta).toEqual({ added: [], removed: [] });
      expect(result).not.toHaveProperty('addedDiagnostics');
      if (mode === 'apply') expect(result).not.toHaveProperty('reverted');
      else expect(result.reverted).toBe(false);
    }
    expect(result.warnings.every((warning) => typeof warning === 'string')).toBe(true);
    expect(result.warnings).toEqual(['diagnosticsDelta excludes files that could not be checked (no healthy project owns them): src/index.ts']);
  });

  it('relativizes files, lists out-of-root ones in external, and reshapes delta entries without start', () => {
    const r = writerResult(
      { sequence: 3, files: [inside, outside], warnings: ['w'], diagnosticsDelta: { added: [diag(inside, 4)], removed: [diag(outside, 2)] } },
      root,
    );
    expect(r).toEqual({
      sequence: 3,
      files: ['src/index.ts', outside],
      warnings: ['w'],
      diagnosticsDelta: {
        added: [{ file: 'src/index.ts', line: 4, character: 14, code: 2451, message: "Cannot redeclare block-scoped variable 'x'." }],
        removed: [{ file: outside, line: 2, character: 14, code: 2451, message: "Cannot redeclare block-scoped variable 'x'." }],
      },
      external: [outside],
    });
  });

  it('renders structured warning paths in order while preserving opaque strings and exact external identities', () => {
    const comma = normalizePath(resolve(root, 'src/a,b.ts'));
    const warningOnly = normalizePath(resolve(root, '../warning-only.ts'));
    const caseDistinct = warningOnly.replace('warning-only.ts', 'WARNING-only.ts');
    const opaque = `opaque warning containing ${inside}, ${outside}`;
    const r = writerResult({
      sequence: 4,
      files: [inside, outside],
      warnings: [
        opaque,
        { kind: 'unchecked-files', files: [comma.replace(/\//g, '\\'), outside.replace(/\//g, '\\'), warningOnly, warningOnly.replace(/\//g, '\\'), caseDistinct] },
        'last warning',
      ],
      diagnosticsDelta: { added: [diag(outside, 4)], removed: [] },
    }, root);
    expect(r).toEqual({
      sequence: 4,
      files: ['src/index.ts', outside],
      warnings: [
        opaque,
        `diagnosticsDelta excludes files that could not be checked (no healthy project owns them): src/a,b.ts, ${outside}, ${warningOnly}, ${warningOnly}, ${caseDistinct}`,
        'last warning',
      ],
      diagnosticsDelta: { added: [{ file: outside, line: 4, character: 14, code: 2451, message: diag(outside, 4).message }], removed: [] },
      external: [outside, warningOnly, caseDistinct],
    });
  });

  it('reshapes apply_with_verify addedDiagnostics and keeps reverted', () => {
    const r = writerResult({ sequence: 2, files: [inside], warnings: [], reverted: true, addedDiagnostics: [diag(inside, 4)] }, root);
    expect(r).toEqual({
      sequence: 2,
      files: ['src/index.ts'],
      warnings: [],
      reverted: true,
      addedDiagnostics: [{ file: 'src/index.ts', line: 4, character: 14, code: 2451, message: "Cannot redeclare block-scoped variable 'x'." }],
    });
    expect(r.addedDiagnostics![0]).not.toHaveProperty('start');
  });

  it('passes a null delta through and omits an absent one (reverts)', () => {
    expect(writerResult({ sequence: 1, files: [inside], warnings: [], diagnosticsDelta: null }, root).diagnosticsDelta).toBeNull();
    const revert = writerResult({ sequence: 1, files: [inside], warnings: [] }, root);
    expect(revert).toEqual({ sequence: 1, files: ['src/index.ts'], warnings: [] });
  });
});

describe('relativizer under a junction/symlink root', () => {
  it('relativizes both root spellings and flags only external diagnostic paths', () => {
    const tmp = realpathSync.native(mkdtempSync(join(tmpdir(), 'tsc-mcp-rel-')));
    try {
      mkdirSync(join(tmp, 'real-target-dir', 'src'), { recursive: true });
      writeFileSync(join(tmp, 'real-target-dir', 'src', 'a.ts'), '');
      symlinkSync(join(tmp, 'real-target-dir'), join(tmp, 'l'), 'junction');
      const want = { path: 'src/a.ts', external: false };
      expect(relativizer(join(tmp, 'l'))(join(tmp, 'real-target-dir', 'src', 'a.ts'))).toEqual(want);
      expect(relativizer(join(tmp, 'real-target-dir'))(join(tmp, 'l', 'src', 'a.ts'))).toEqual(want);

      const dir = join(tmp, 'l');
      const alias = join(tmp, 'real-target-dir', 'src', 'a.ts');
      const related = [{ file: outside, message: 'external', line: 1 }, { file: alias, message: 'alias' }, { message: 'no file' }];
      const details = diagnosticDetailsResult({ ...rawDiagnosticDetails, file: outside, related }, dir);
      expect.soft(details).toStrictEqual({
        ...rawDiagnosticDetails, file: outside, queriedFileExternal: true,
        related: [{ ...related[0], external: true }, { file: want.path, message: 'alias' }, { message: 'no file' }],
      });
      expect(diagnosticDetailsResult({ ...rawDiagnosticDetails, file: alias }, dir)).toStrictEqual({
        ...rawDiagnosticDetails, file: want.path,
      });

      const items = [{ ...rawDiagnosticDetails.diagnostic, severity: 'error' as const, file: outside, start: 16 }];
      const summary = summarize(items);
      const project = { items, summary, total: 1, omitted: 0, truncated: false };
      expect(diagnosticsResult({ ...project, unchecked: [alias] }, dir)).not.toHaveProperty('uncheckedExternal');
      const first = normalizePath(resolve('tsconfig.json'));
      const second = normalizePath(resolve('package.json'));
      expect.soft(diagnosticsResult({ ...project, unchecked: [first, alias, first, second] }, dir)).toMatchObject({
        unchecked: [first, want.path, first, second], uncheckedExternal: [first, second], external: [outside],
      });
      const workspace = workspaceDiagnosticsResult({
        summary, topFiles: [{ file: outside, count: 2 }, { file: alias, count: 1 }], filesChecked: 2, filesWithDiagnostics: 2, projects: 1,
      }, dir);
      expect(workspace.topFiles).toStrictEqual([{ file: outside, count: 2, external: true }, { file: want.path, count: 1 }]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('keeps graph spellings distinct across site groups, coverage and ambient declarations', () => {
    const tmp = realpathSync.native(mkdtempSync(join(tmpdir(), 'tsc-mcp-rel-')));
    try {
      const real = join(tmp, 'real');
      const link = join(tmp, 'link');
      const alias = join(tmp, 'alias');
      mkdirSync(real);
      symlinkSync(real, link, 'junction');
      symlinkSync(real, alias, 'junction');
      const projects = [link, real].map((dir) => join(dir, 'child.json'));
      const files = [link, real, alias].map((dir) => join(dir, 'a.ts'));
      const items = files.flatMap((source, i): ModuleFact[] => {
        const site = {
          project: projects[i === 0 ? 0 : 1]!, source, typeOnly: false, start: 0, length: 5, line: 1, character: 1,
          src: "import './a';", kind: 'import' as const,
        };
        return [
          { ...site, resolution: 'file', target: source, specifier: './a', externalLibrary: false, incomplete: false },
          { ...site, resolution: 'unresolved', specifier: './missing', incomplete: false },
          { ...site, resolution: 'nonliteral', kind: 'dynamicImport', expression: 'name', incomplete: false },
        ];
      });
      const answer = moduleDependenciesResult({
        items: [...items, {
          ...items[0]!, resolution: 'ambient', specifier: 'ambient', ambient: 'ambient', incomplete: true,
          declarations: [...files, outside].map((file) => ({ file, line: 1, character: 1 })),
        }],
        projects, incompleteProjects: [projects[1]!],
        failed: [{ project: join(alias, 'child.json'), code: 'InvalidTsconfig', message: 'broken' }],
        incomplete: true, cap: 100, total: items.length + 1, omitted: 0, truncated: false,
      }, link);
      const violations = layerViolationsResult({
        items: [{
          project: projects[1]!, source: files[1]!, target: outside, sourceLayer: 1, targetLayer: 0,
          kind: 'import', typeOnly: false, specifier: './a', start: 0, length: 5, line: 1, character: 1,
          src: "import './a';", incomplete: true,
        }],
        unmatchedLayerPatterns: [], projects, incompleteProjects: [projects[1]!],
        failed: [{ project: join(alias, 'child.json'), code: 'InvalidTsconfig', message: 'broken' }],
        incomplete: true, cap: 100, total: 1, omitted: 0, truncated: false,
      }, link);
      expect(violations).toMatchObject({
        results: [{ project: '../real/child.json', source: '../real/a.ts', target: outside }],
        incompleteProjects: ['../real/child.json'], failed: [{ project: '../alias/child.json' }], external: [outside],
      });
      const keys = ['a.ts', '../real/a.ts', '../alias/a.ts'];
      const configs = ['child.json', '../real/child.json'];
      const coupling = couplingMetricsResult({
        items: [{
          project: projects[1]!, source: files[1]!, ca: 0, ce: 0, instability: null, incomplete: true,
          externalDependencies: [join(alias, 'pkg.d.ts'), outside],
        }],
        projects, incompleteProjects: [projects[1]!],
        failed: [{ project: join(alias, 'child.json'), code: 'InvalidTsconfig', message: 'broken' }],
        incomplete: true, cap: 100, total: 1, omitted: 0, truncated: false,
      }, link);
      expect(coupling).toMatchObject({
        projects: configs, incompleteProjects: [configs[1]], failed: [{ project: '../alias/child.json' }], external: [outside],
        results: [{ project: configs[1], source: keys[1], externalDependencies: ['../alias/pkg.d.ts', outside] }],
      });
      const duplicates = duplicatedCodeResult({
        items: [{
          tokenCount: 20, occurrenceCount: 4, omittedOccurrences: 0,
          occurrences: [...files, outside].map((source) => ({
            project: projects[1]!, source, start: 0, length: 20, line: 1, character: 1,
          })),
        }],
        projects, failed: [{ project: join(alias, 'child.json'), code: 'InvalidTsconfig', message: 'broken' }],
        incomplete: true, cap: 100, total: 1, omitted: 0, truncated: false,
      }, link);
      expect(duplicates).toMatchObject({
        projects: configs, failed: [{ project: '../alias/child.json' }], external: [outside], incomplete: true,
        results: [{ occurrences: [...keys, outside].map((source) => ({ source, project: configs[1] })) }],
      });
      const imports = unusedImportsResult({
        items: [...files, outside].map((source) => ({
          source, project: projects[1]!, name: 'A', kind: 'named', specifier: './lib', typeOnly: true,
          usage: 'partial', start: 8, length: 1, line: 1, character: 9,
        })),
        projects, failed: [{ project: join(alias, 'child.json'), code: 'InvalidTsconfig', message: 'broken' }],
        incomplete: true, cap: 100, total: 4, omitted: 0, truncated: false,
      }, link);
      expect(imports).toMatchObject({
        projects: configs, failed: [{ project: '../alias/child.json' }], external: [outside], incomplete: true,
        results: [...keys, outside].map((source) => ({ source, project: configs[1], specifier: './lib' })),
      });
      const coverage = typeCoverageResult({
        items: [...files, outside].map((source) => ({
          source, project: projects[1]!, name: 'x', kind: 'variable', classification: 'explicit',
          start: 4, length: 1, line: 1, character: 5,
        })),
        projects, failed: [{ project: join(alias, 'child.json'), code: 'InvalidTsconfig', message: 'broken' }],
        incomplete: true, cap: 4, total: 8, explicitAny: 4, inferredAny: 1, coverage: 3 / 8, omitted: 1, truncated: true,
      }, link);
      expect(coverage).toMatchObject({
        projects: configs, failed: [{ project: '../alias/child.json' }], external: [outside], incomplete: true,
        total: 8, explicitAny: 4, inferredAny: 1, coverage: 3 / 8, omitted: 1, truncated: true,
        results: [...keys, outside].map((source) => ({ source, project: configs[1], classification: 'explicit' })),
      });
      const cohesion = cohesionMetricsResult({
        items: [...files, outside].map((source) => ({
          source, project: projects[1]!, name: null, kind: 'ClassExpression', start: 0, length: 8,
          line: 1, character: 1, numerator: 1, denominator: 3, score: 1 / 3,
        })),
        projects, failed: [{ project: join(alias, 'child.json'), code: 'InvalidTsconfig', message: 'broken' }],
        incomplete: true, cap: 100, total: 4, omitted: 0, truncated: false,
      }, link);
      expect(cohesion).toMatchObject({
        projects: configs, failed: [{ project: '../alias/child.json' }], external: [outside], incomplete: true,
        results: [...keys, outside].map((source) => ({ source, project: configs[1], score: 1 / 3 })),
      });
      const metrics = complexityMetricsResult({
        items: [...files, outside].map((source) => ({
          source, project: projects[1]!, name: null, kind: 'ArrowFunction', start: 0, length: 5,
          line: 1, character: 1, score: 1, branches: { if: 0, loop: 0, case: 0, catch: 0, ternary: 0, and: 0, or: 0, nullish: 0 },
        })),
        projects, failed: [{ project: join(alias, 'child.json'), code: 'InvalidTsconfig', message: 'broken' }],
        incomplete: true, cap: 100, total: 4, omitted: 0, truncated: false,
      }, link);
      expect(metrics).toMatchObject({
        projects: configs, failed: [{ project: '../alias/child.json' }], external: [outside],
        results: [...keys, outside].map((source) => ({ source, project: configs[1] })),
      });
      for (const group of [answer.results, answer.unresolved, answer.nonliteral]) {
        expect(Object.keys(group)).toEqual(keys);
      }
      for (const [i, file] of keys.entries()) {
        expect(answer.results[file]![0]).toMatchObject({ target: file, project: configs[i === 0 ? 0 : 1] });
      }
      expect(answer.results['a.ts']![1]).toMatchObject({
        declarations: [...keys, outside].map((file) => ({ file })),
      });
      expect(answer).toMatchObject({
        projects: configs, incompleteProjects: [configs[1]], failed: [{ project: '../alias/child.json' }], external: [outside],
      });
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it.runIf(process.platform === 'win32')('keeps a contained cross-drive graph address absolute without flagging it external', () => {
    const drive = inside.startsWith('C:') ? 'D:' : 'C:';
    const linkedRoot = drive + '/link';
    const project = normalizePath(join(root, 'tsconfig.json'));
    _setRealpathForTest((path) => realpathSync.native(path === linkedRoot ? root : path));
    try {
      const answer = moduleDependenciesResult({
        items: [], projects: [project], incompleteProjects: [], failed: [],
        incomplete: false, cap: 100, total: 0, omitted: 0, truncated: false,
      }, linkedRoot);
      expect(answer.projects).toEqual([project]);
      expect(answer.external).toBeUndefined();
    } finally {
      _resetRealpathForTest();
    }
  });
});

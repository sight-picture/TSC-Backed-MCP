import { describe, expect, it, onTestFinished, type TestContext } from 'vitest';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, parse, resolve } from 'node:path';
import {
  MAX_TS_VERSION,
  MIN_TS_VERSION,
  TS_API_MEMBERS,
  TsResolutionError,
  resolveTypeScript,
} from '../src/compiler/resolve-typescript.js';
import { errorCodeOf } from '../src/core/error-codes.js';

// Real compilers come from the version-matrix trees (test/matrix/install.mjs, run by the vitest
// global setup) instead of a sibling repo on this machine.
const MATRIX_VERSION = '5.6.3';
const realProject = resolve('test/matrix', `ts-${MATRIX_VERSION}`);

// Keep the fixture outside the repo so it cannot inherit the repo's TypeScript.
function scratchWithoutTypeScript(onTestFinished: OnTestFinished, allocate: (prefix: string) => string): string {
  let dir: string;
  try {
    dir = allocate(join(parse(process.cwd()).root, 'tsc-mcp-noresolve-'));
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code !== 'EACCES' && code !== 'EPERM' && code !== 'EROFS') throw e;
    dir = allocate(join(tmpdir(), 'tsc-mcp-noresolve-'));
  }
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const workspaceDir = join(dir, 'workspace');
  mkdirSync(join(dir, 'node_modules', '.vite'), { recursive: true });
  mkdirSync(workspaceDir);
  const require = createRequire(import.meta.url);
  expect(() => require.resolve('typescript', { paths: [workspaceDir] })).toThrowError(
    expect.objectContaining({ code: 'MODULE_NOT_FOUND' }),
  );
  return workspaceDir;
}

describe('resolveTypeScript', () => {
  it('resolves the workspace copy and reports where it came from', () => {
    const r = resolveTypeScript(realProject);
    expect(r.version).toBe(MATRIX_VERSION);
    expect(r.resolvedFrom.replace(/\\/g, '/')).toContain(`/ts-${MATRIX_VERSION}/node_modules/typescript/`);
  });

  it.each(['native', 'EACCES', 'EPERM', 'EROFS'])('throws with the attempted chain when ancestor node_modules contains only an unrelated cache (%s)', (allocation) => {
    const attempted: string[] = [];
    const dir = scratchWithoutTypeScript(onTestFinished, (prefix) => {
      attempted.push(prefix);
      if (allocation !== 'native' && attempted.length === 1) {
        throw Object.assign(new Error(allocation), { code: allocation });
      }
      return mkdtempSync(prefix);
    });
    expect(attempted[0]).toBe(join(parse(process.cwd()).root, 'tsc-mcp-noresolve-'));
    if (allocation !== 'native') {
      expect(attempted).toHaveLength(2);
      expect(attempted[1]).toBe(join(tmpdir(), 'tsc-mcp-noresolve-'));
    }
    expect(() => resolveTypeScript(dir)).toThrowError(TsResolutionError);
    try {
      resolveTypeScript(dir);
    } catch (e) {
      expect((e as TsResolutionError).chain.length).toBeGreaterThan(0);
      expect((e as TsResolutionError).message).toMatch(/npm install/);
      expect((e as TsResolutionError).message).toContain(dir);
    }
  });

  it.each([
    ['below the floor', '5.0.4'],
    // regression: Number() on a dotted prerelease segment is NaN
    ['that is a prerelease below the floor', '5.6.0-beta'],
    ['at the ceiling', MAX_TS_VERSION],
    ['above the ceiling', '7.1.0'],
  ])('refuses a version %s with its own code and the fallback advice', (_case, version) => {
    const typescriptPath = fakeTsPath(onTestFinished, version);
    const error = thrownBy(() => resolveTypeScript(realProject, { typescriptPath }));
    expect(error.name).toBe('TsUnsupportedVersionError');
    expect(errorCodeOf(error)).toBe('TsUnsupportedVersion');
    expect(error.message).toBe(
      `typescript supported range is >=${MIN_TS_VERSION} <${MAX_TS_VERSION}; found ${version} (resolved from ${typescriptPath}). ` +
        'Semantic tools cannot analyse this project; use `tsc --noEmit` and text search instead. ' +
        'Retrying workspace_load will not help while this TypeScript version is installed.',
    );
  });

  it('refuses when a manifest member is missing, listing it, as a resolution failure', ({ onTestFinished }) => {
    const typescriptPath = fakeTsPath(onTestFinished, '5.9.3', ['getRenameInfo']);
    const error = thrownBy(() => resolveTypeScript(realProject, { typescriptPath }));
    expect(error.message).toMatch(/getRenameInfo/);
    expect(errorCodeOf(error)).toBe('TsResolution');
  });

  it('manifest uses compiler names, not LSP vocabulary', () => {
    expect(TS_API_MEMBERS).toContain('getRenameInfo');
    expect(TS_API_MEMBERS).not.toContain('prepareRename');
  });

  // --- Fix round 1 regression coverage -----------------------------------

  it('refuses when the factory exists but a constructed LanguageService instance is missing a member', ({ onTestFinished }) => {
    // This is the case a factory-presence check cannot catch: the module
    // exports a real `createLanguageService`, so any validation that merely
    // asks "does the factory exist?" reports a clean pass here. Only probing
    // the constructed INSTANCE finds the gap.
    expect(() =>
      resolveTypeScript(realProject, {
        typescriptPath: fakeTsPathWithFactory(onTestFinished, '5.9.3', 'getRenameInfo'),
      }),
    ).toThrowError(/getRenameInfo/);
  });

  it('refuses a module with an in-range version but no createLanguageService (TS-7-shaped), naming the missing factory', ({ onTestFinished }) => {
    expect(() =>
      resolveTypeScript(realProject, { typescriptPath: fakeTsPathNoFactory(onTestFinished, '6.5.0') }),
    ).toThrowError(/createLanguageService/);
  });

  it('refuses typescript 7.0.2 via the version ceiling', () => {
    // Uses this repo's OWN devDependency TypeScript (7.0.2) as the fixture —
    // the real package the ceiling exists to reject, not a stand-in.
    const require = createRequire(import.meta.url);
    const realSeven = require.resolve('typescript');
    const error = thrownBy(() => resolveTypeScript(realProject, { typescriptPath: realSeven }));
    expect(errorCodeOf(error)).toBe('TsUnsupportedVersion');
    expect(error.message).toMatch(new RegExp(`${MAX_TS_VERSION}[\\s\\S]*7\\.0\\.2`));
  });

});

type OnTestFinished = TestContext['onTestFinished'];

function thrownBy(run: () => unknown): Error {
  try {
    run();
  } catch (error) {
    if (error instanceof Error) return error;
    throw error;
  }
  throw new Error('expected a throw');
}

// Writes a throwaway module that mimics `typescript` with a chosen version
// and optionally omits LanguageService members, so floor and manifest
// enforcement are testable without installing old compilers. Shaped with a
// top-level `__ls` object — the TEST-HARNESS-ONLY stand-in for a constructed
// LanguageService instance (see resolve-typescript.ts). Never how a real
// `typescript` package is shaped.
function fakeTsPath(onTestFinished: OnTestFinished, version: string, omit: string[] = []): string {
  const members = TS_API_MEMBERS.filter((m) => !omit.includes(m));
  const body = members.map((m) => `  ${m}: () => undefined,`).join('\n');
  return writeFakeModule(
    onTestFinished,
    `module.exports = {\n  version: '${version}',\n  __ls: {\n${body}\n  },\n};\n`,
  );
}

// Writes a throwaway module shaped like the REAL production path: a
// `createLanguageService(host)` factory that returns an instance carrying
// every TS_API_MEMBERS member except `omitMember`. No `__ls` — this exercises
// resolveTypeScript's factory-exists + constructed-instance validation, not
// the test-harness `__ls` shortcut.
function fakeTsPathWithFactory(onTestFinished: OnTestFinished, version: string, omitMember: string): string {
  const members = TS_API_MEMBERS.filter((m) => m !== omitMember);
  const body = members.map((m) => `      ${m}: () => undefined,`).join('\n');
  return writeFakeModule(
    onTestFinished,
    `module.exports = {\n  version: '${version}',\n  createLanguageService: function (host) {\n    return {\n${body}\n    };\n  },\n};\n`,
  );
}

// Writes a throwaway module with only a `version` field — no `createLanguageService`
// at all, the shape a target workspace on TypeScript 7's native-Go-port API
// actually has (createLanguageService, createProgram, sys, readConfigFile and
// ScriptSnapshot are all undefined there).
function fakeTsPathNoFactory(onTestFinished: OnTestFinished, version: string): string {
  return writeFakeModule(onTestFinished, `module.exports = {\n  version: '${version}',\n};\n`);
}

function writeFakeModule(onTestFinished: OnTestFinished, source: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'faketsc-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'index.cjs');
  writeFileSync(file, source);
  return file;
}

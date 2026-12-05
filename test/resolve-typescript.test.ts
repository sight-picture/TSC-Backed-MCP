import { describe, expect, it, type TestContext } from 'vitest';
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, parse, resolve } from 'node:path';
import {
  MAX_TS_VERSION,
  MIN_TS_VERSION,
  TS_API_MEMBERS,
  TsResolutionError,
  resolveTypeScript,
} from '../src/compiler/resolve-typescript.js';

// Real compilers come from the version-matrix trees (test/matrix/install.mjs, run by the vitest
// global setup) instead of a sibling repo on this machine.
const MATRIX_VERSION = '5.6.3';
const realProject = resolve('test/matrix', `ts-${MATRIX_VERSION}`);

// A scratch dir with no node_modules anywhere above it: directly under the filesystem root where
// that is writable (Windows), else under the OS temp dir (POSIX `/` needs root). The ancestor check
// keeps the "unresolvable" premise honest whichever location is used.
function scratchWithoutNodeModules(onTestFinished: OnTestFinished): string {
  let dir: string;
  try {
    dir = mkdtempSync(join(parse(process.cwd()).root, 'tsc-mcp-noresolve-'));
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code !== 'EACCES' && code !== 'EPERM') throw e;
    dir = mkdtempSync(join(tmpdir(), 'tsc-mcp-noresolve-'));
  }
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  for (let p = dirname(dir); ; p = dirname(p)) {
    expect(existsSync(join(p, 'node_modules')), `${p}/node_modules would make typescript resolvable`).toBe(false);
    if (dirname(p) === p) break;
  }
  return dir;
}

describe('resolveTypeScript', () => {
  it('resolves the workspace copy and reports where it came from', () => {
    const r = resolveTypeScript(realProject);
    expect(r.version).toBe(MATRIX_VERSION);
    expect(r.resolvedFrom.replace(/\\/g, '/')).toContain(`/ts-${MATRIX_VERSION}/node_modules/typescript/`);
  });

  it('throws with the attempted chain when typescript is unresolvable', ({ onTestFinished }) => {
    const dir = scratchWithoutNodeModules(onTestFinished);
    expect(() => resolveTypeScript(dir)).toThrowError(TsResolutionError);
    try {
      resolveTypeScript(dir);
    } catch (e) {
      expect((e as TsResolutionError).chain.length).toBeGreaterThan(0);
      expect((e as TsResolutionError).message).toMatch(/npm install/);
      expect((e as TsResolutionError).message).toContain(dir);
    }
  });

  it('refuses a version below the floor, naming floor and found', ({ onTestFinished }) => {
    expect(() =>
      resolveTypeScript(realProject, { typescriptPath: fakeTsPath(onTestFinished, '5.0.4') }),
    ).toThrowError(new RegExp(`${MIN_TS_VERSION}[\\s\\S]*5\\.0\\.4`));
  });

  it('refuses when a manifest member is missing, listing it', ({ onTestFinished }) => {
    expect(() =>
      resolveTypeScript(realProject, { typescriptPath: fakeTsPath(onTestFinished, '5.9.3', ['getRenameInfo']) }),
    ).toThrowError(/getRenameInfo/);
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
    expect(() =>
      resolveTypeScript(realProject, { typescriptPath: realSeven }),
    ).toThrowError(new RegExp(`${MAX_TS_VERSION}[\\s\\S]*7\\.0\\.2`));
  });

  it('refuses a prerelease below the floor (regression: Number() on a dotted prerelease segment is NaN)', ({ onTestFinished }) => {
    expect(() =>
      resolveTypeScript(realProject, { typescriptPath: fakeTsPathNoFactory(onTestFinished, '5.6.0-beta') }),
    ).toThrowError(new RegExp(`${MIN_TS_VERSION}[\\s\\S]*5\\.6\\.0-beta`));
  });
});

type OnTestFinished = TestContext['onTestFinished'];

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

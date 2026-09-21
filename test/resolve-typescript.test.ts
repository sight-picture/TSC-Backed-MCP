import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import {
  MIN_TS_VERSION,
  TS_API_MEMBERS,
  TsResolutionError,
  resolveTypeScript,
} from '../src/compiler/resolve-typescript.js';

const realProject = 'C:/Code-Repo/IT-Chat-Bot/src/web';

describe('resolveTypeScript', () => {
  it('resolves the workspace copy and reports where it came from', () => {
    const r = resolveTypeScript(realProject);
    expect(r.version).toBe('5.6.3');
    expect(r.resolvedFrom).toContain('IT-Chat-Bot');
  });

  it('throws with the attempted chain when typescript is unresolvable', () => {
    try {
      resolveTypeScript('C:/Windows/Temp');
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(TsResolutionError);
      expect((e as TsResolutionError).chain.length).toBeGreaterThan(0);
      expect((e as TsResolutionError).message).toMatch(/npm install/);
    }
  });

  it('refuses a version below the floor, naming floor and found', () => {
    expect(() =>
      resolveTypeScript(realProject, { typescriptPath: fakeTsPath('5.0.4') }),
    ).toThrowError(new RegExp(`${MIN_TS_VERSION}[\\s\\S]*5\\.0\\.4`));
  });

  it('refuses when a manifest member is missing, listing it', () => {
    expect(() =>
      resolveTypeScript(realProject, { typescriptPath: fakeTsPath('5.9.3', ['getRenameInfo']) }),
    ).toThrowError(/getRenameInfo/);
  });

  it('manifest uses compiler names, not LSP vocabulary', () => {
    expect(TS_API_MEMBERS).toContain('getRenameInfo');
    expect(TS_API_MEMBERS).not.toContain('prepareRename');
  });
});

// Writes a throwaway module that mimics `typescript` with a chosen version
// and optionally omits LanguageService members, so floor and manifest
// enforcement are testable without installing old compilers.
function fakeTsPath(version: string, omit: string[] = []): string {
  const require = createRequire(import.meta.url);
  const fs = require('node:fs') as typeof import('node:fs');
  const os = require('node:os') as typeof import('node:os');
  const path = require('node:path') as typeof import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'faketsc-'));
  const members = TS_API_MEMBERS.filter((m) => !omit.includes(m));
  const body = members.map((m) => `  ${m}: () => undefined,`).join('\n');
  const file = path.join(dir, 'index.cjs');
  fs.writeFileSync(
    file,
    `module.exports = {\n  version: '${version}',\n  __ls: {\n${body}\n  },\n};\n`,
  );
  return file;
}

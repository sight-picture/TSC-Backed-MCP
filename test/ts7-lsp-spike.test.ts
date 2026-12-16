import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { compare } from '../scripts/ts7-lsp-spike.mjs';

const hit = { file: 'good.ts', line: 2, col: 3 };
const failed = { error: 'request failed' };
const mixed = { 'good.ts': [hit], 'bad.ts': failed };

function diagnostics(files: Record<string, unknown>, backend: unknown) {
  return compare({ tools: { diagnostics: files } }, { tools: { diagnostics: { files: backend } } }).diagnostics.all;
}

it.each([
  ['backend error', { 'good.ts': [] }, failed, []],
  ['LSP error', { 'bad.ts': failed }, [], { 'bad.ts': failed }],
  ['mixed LSP results', mixed, [hit], mixed],
  ['both sides failed', mixed, failed, mixed],
] as const)('preserves diagnostic details for %s', (_name, files, backend, lsp) => {
  expect(diagnostics(files, backend)).toEqual({ note: 'error on one side', lsp, backend });
});

it('compares successful empty and differing results', () => {
  expect(diagnostics({ 'good.ts': [] }, [])).toEqual({ lsp: 0, backend: 0, onlyLsp: [], onlyBackend: [] });
  expect(diagnostics({ 'good.ts': [hit] }, [])).toMatchObject({ lsp: 1, backend: 0, onlyLsp: ['good.ts:2:3'] });
});

it('starts the fixture CLI through direct and aliased paths', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'ts7-spike-cli-'));
  try {
    const script = fileURLToPath(new URL('../scripts/ts7-lsp-spike.mjs', import.meta.url));
    const alias = join(scratch, 'alias');
    symlinkSync(dirname(script), alias, process.platform === 'win32' ? 'junction' : 'dir');
    for (const [index, entry] of [script, join(alias, 'ts7-lsp-spike.mjs')].entries()) {
      const fixture = join(scratch, String(index));
      execFileSync(process.execPath, [entry, '--make-utf16-fixture', fixture], { timeout: 15000 });
      expect(readFileSync(join(fixture, 'src', 'utf16.ts'), 'utf8')).toContain('😀😀');
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

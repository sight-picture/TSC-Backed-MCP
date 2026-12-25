import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';
import { childPids, leftovers, compare } from '../scripts/ts7-lsp-spike.mjs';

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

vi.mock('node:child_process', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:child_process')>();
  return { ...original, execFileSync: vi.fn(original.execFileSync) };
});

function withPs(output: string | Error, action: () => void) {
  const descriptor = Object.getOwnPropertyDescriptor(process, 'platform')!;
  const mock = vi.mocked(execFileSync);
  try {
    Object.defineProperty(process, 'platform', { value: 'linux' });
    mock.mockImplementation((_command, args) => {
      // Model the observed GNU no-match failure only for the old command.
      if (args?.includes('--ppid')) throw Object.assign(new Error('no matches'), { status: 1 });
      expect(_command).toBe('ps');
      expect(args).toEqual(['-e', '-o', 'pid=,ppid=']);
      if (output instanceof Error) throw output;
      return output;
    });
    action();
  } finally {
    Object.defineProperty(process, 'platform', descriptor);
    mock.mockImplementation(realExecFileSync);
  }
}
const { execFileSync: realExecFileSync } = await vi.importActual<typeof import('node:child_process')>('node:child_process');

it.each([
  ['no matching children', '10 1\n20 10\n', []],
  ['empty table', '', []],
  ['matching children', '10 1\n30 42\n31 42\n', [30, 31]],
  ['whitespace and CRLF', '  30  42\r\n\t31 42 \r\n', [30, 31]],
  ...['30', '30 42 extra', 'bad 42', '-30 42', '0 42', '30 -1', '9007199254740992 42', '30 9007199254740992', '30 42\nbad 1'].map((text) => ['malformed ' + text, text, null] as const),
  ['status 1', Object.assign(new Error('ps failed'), { status: 1 }), null],
  ['status 2', Object.assign(new Error('ps failed'), { status: 2 }), null],
] as const)('enumerates POSIX children: %s', (_name, output, expected) => {
  withPs(output, () => expect(childPids(42)).toEqual(expected));
});

it('preserves unknown enumeration and unions live known children without duplicates', () => {
  const kill = vi.spyOn(process, 'kill').mockImplementation((pid) => {
    if (pid === 99) throw new Error('gone');
    return true;
  });
  try {
    withPs('30 42\n31 42\n', () => expect(leftovers([30, 32, 99], 42)).toEqual([30, 32, 31]));
    withPs(new Error('ps failed'), () => expect(leftovers([32], 42)).toBeNull());
  } finally {
    kill.mockRestore();
  }
});

it.skipIf(process.platform === 'win32')('enumerates an owned live Node child with real ps', async () => {
  const child = spawn(process.execPath, ['-e', "process.stdout.write('ready');process.stdin.resume()"], { stdio: ['pipe', 'pipe', 'pipe'], timeout: 5000, killSignal: 'SIGKILL' });
  const exited = new Promise<void>((resolve, reject) => {
    child.once('exit', () => resolve());
    child.once('error', reject);
  });
  try {
    await new Promise<void>((resolve, reject) => {
      child.stdout.once('data', () => resolve());
      child.once('error', reject);
      child.once('exit', () => reject(new Error('child exited before readiness')));
    });
    expect(childPids(process.pid)).toContain(child.pid);
    expect(childPids(child.pid)).toEqual([]);
  } finally {
    child.kill();
    await exited;
  }
}, 15000);

it('reports clean actual CLI shutdown through the protocol peer', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'ts7-spike-clean-'));
  try {
    const script = fileURLToPath(new URL('../scripts/ts7-lsp-spike.mjs', import.meta.url));
    const peer = fileURLToPath(new URL('./helpers/ts7-spike-lsp-peer.mjs', import.meta.url));
    const reportPath = join(scratch, 'report.json');
    execFileSync(process.execPath, [script, '--make-utf16-fixture', scratch], { timeout: 15000 });
    const stdout = execFileSync(process.execPath, [script, '--workspace', scratch, '--tsc', peer, '--via-shim', '--no-backend', '--json', reportPath], { timeout: 30000, encoding: 'utf8' });
    expect(stdout).toContain('leftover pids: []');
    const report = JSON.parse(readFileSync(reportPath, 'utf8'));
    expect(report.lsp.leftoverPids).toEqual([]);
    expect(report.lsp.errors).toEqual([]);
    expect(report.lsp.exit).toEqual({ code: 0, signal: null });
    expect(report.lsp.command).toContain(peer);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}, 45000);

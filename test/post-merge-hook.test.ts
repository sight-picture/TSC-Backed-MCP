import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { scratchEnv, scratchGit } from './helpers/scratch-git.js';

// Runs the versioned hook with the real npm in a throwaway package whose build records each run.
// `git hook run` reports the hook's own status; `git merge` and `git pull` ignore it.
const HOOKS = fileURLToPath(new URL('../.githooks', import.meta.url)).replace(/\\/g, '/');
// npm starts several times slower than the tests' own work, and a sync spawn cannot be interrupted.
const CHILD_TIMEOUT = 45_000;
const TEST_TIMEOUT = 60_000;

let dir: string;
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function mergeThenRunHook(changedPath: string, buildExit: number) {
  dir = mkdtempSync(join(tmpdir(), 'tsc-mcp-hook-'));
  const write = (rel: string, content: string): void => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), content);
  };
  const git = (...args: string[]): string => scratchGit(dir, args);
  const commitAll = (): void => {
    git('add', '-A');
    git('commit', '-q', '-m', 'c');
  };
  git('init', '-q', '-b', 'main');
  write('package.json', JSON.stringify({ name: 'hook-fixture', private: true, scripts: { build: 'node build.cjs' } }));
  write('build.cjs', `require('node:fs').appendFileSync('build-runs', 'x'); process.exit(${buildExit});\n`);
  commitAll();
  git('checkout', '-q', '-b', 'incoming');
  write(changedPath, 'new\n');
  commitAll();
  git('checkout', '-q', 'main');
  git('merge', '-q', '--ff-only', 'incoming'); // sets ORIG_HEAD, as the merge that fires the hook does

  const res = spawnSync('git', ['-c', `core.hooksPath=${HOOKS}`, 'hook', 'run', 'post-merge', '--', '0'], {
    cwd: dir,
    env: scratchEnv({ npm_config_update_notifier: 'false' }),
    encoding: 'utf8',
    timeout: CHILD_TIMEOUT,
  });
  const runs = join(dir, 'build-runs');
  return { status: res.status, stdout: res.stdout, stderr: res.stderr, builds: existsSync(runs) ? readFileSync(runs, 'utf8').length : 0 };
}

describe('.githooks/post-merge', () => {
  it('exits with the status of a failed build, after one attempt', () => {
    const r = mergeThenRunHook('src/a.ts', 3);
    expect(r.builds, r.stderr).toBe(1);
    expect(r.stderr).toContain('npm run build FAILED');
    expect(r.status).toBe(3);
  }, TEST_TIMEOUT);

  it('succeeds when the build succeeds', () => {
    const r = mergeThenRunHook('src/a.ts', 0);
    expect(r.builds, r.stderr).toBe(1);
    expect(r.stderr).not.toContain('FAILED');
    expect(r.status).toBe(0);
  }, TEST_TIMEOUT);

  it('succeeds without building when no build input changed', () => {
    const r = mergeThenRunHook('docs/note.md', 3);
    expect(r.builds).toBe(0);
    expect(r.status).toBe(0);
  }, TEST_TIMEOUT);
});

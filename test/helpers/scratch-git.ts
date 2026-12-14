import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Git for tests that build a throwaway repository: nothing from the caller's repository (an
// inherited GIT_DIR/GIT_WORK_TREE, as when the suite runs from a hook), from the host's git config
// (core.quotePath, core.autocrlf, core.hooksPath) or from an outer `npm test` (npm_config_*, which
// would point a nested npm at this checkout) reaches it.
export function scratchEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const inherited = Object.entries(process.env).filter(([name]) => !/^(git|npm)_/i.test(name));
  return {
    ...Object.fromEntries(inherited),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'test',
    GIT_COMMITTER_EMAIL: 'test@example.invalid',
    ...extra,
  };
}

export function scratchGit(cwd: string, args: string[], input?: string): string {
  return execFileSync('git', args, { cwd, env: scratchEnv(), input, encoding: 'utf8', timeout: 20_000 }).trim();
}

// On Windows a bare `bash` can resolve to WSL's System32\bash.exe; take the one shipped with the git
// that is on PATH (<root>/<mingw64|ucrt64>/libexec/git-core -> <root>/bin/bash.exe).
export function gitBash(): string {
  if (process.platform !== 'win32') return 'bash';
  const execPath = execFileSync('git', ['--exec-path'], { env: scratchEnv(), encoding: 'utf8', timeout: 20_000 }).trim();
  const bash = resolve(execPath, '../../../bin/bash.exe');
  if (!existsSync(bash)) throw new Error(`Git for Windows bash not found at ${bash}`);
  return bash;
}

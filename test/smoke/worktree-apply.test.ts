import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { Runtime } from '../../src/host/runtime.js';
import { createApplyIo } from '../../src/tools/apply-io.js';
import { hashContent } from '../../src/core/hash.js';
import type { EditPreview } from '../../src/core/types.js';
import type { ApplyResult } from '../../src/host/apply.js';

// Layer 5: a WRITE round-trip (rename_preview -> rename_apply -> revert_last_apply) against a real
// repo, run in a disposable git worktree so the primary checkout is never written. The worktree is a
// full checkout of the primary's committed HEAD; its gitignored build inputs (`frontend/node_modules`,
// `frontend/.next`) are junction-grafted from the primary and `next-env.d.ts` is copied, because the
// real tsconfig cannot resolve without them. The junctions are the hazard: an edit that reached a file
// under one would land in the PRIMARY's tree, so the preview is asserted to touch none of them.
//
// OPT-IN ONLY (`TSC_MCP_SMOKE_APPLY=1`, within `npm run test:smoke`): the default `npm test` excludes
// test/smoke/, and even the smoke lane skips this file unless opted in, so nothing but an explicit
// local run ever creates a worktree in TradeWise's `.git`.
const OPT_IN = process.env.TSC_MCP_SMOKE_APPLY === '1';
const ALLOW_MISSING = process.env.TSC_MCP_SMOKE_ALLOW_MISSING === '1';

const PRIMARY = 'C:/Code-Repo/TradeWise';
const FRONTEND = 'frontend';
const TARGET_FILE = 'frontend/src/lib/format/index.ts';
const OLD_NAME = 'formatBps';
const NEW_NAME = 'formatBasisPoints';
const DECLARATION = `export function ${OLD_NAME}(`;
// Declaration, the page that imports it, and its unit test.
const EXPECTED_AFFECTED = 3;
// Gitignored directories grafted into the worktree as junctions (never written through).
const JUNCTIONS = ['node_modules', '.next'] as const;

const present =
  existsSync(join(PRIMARY, FRONTEND, 'tsconfig.json')) &&
  existsSync(join(PRIMARY, FRONTEND, 'node_modules/typescript/package.json'));

const HOOK_TIMEOUT = 180_000;

function git(dir: string, args: string[]): string {
  return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}
const status = (dir: string): string => git(dir, ['status', '--porcelain=v1', '--untracked-files=all']);
const slash = (p: string): string => p.replace(/\\/g, '/');
const sorted = (xs: string[]): string[] => [...xs].sort();

describe.runIf(OPT_IN)('layer 5: rename apply/revert round-trip in a disposable TradeWise worktree', () => {
  if (!present) {
    // Opted in but the target is absent: a loud failure (a smoke test that skips proves nothing),
    // unless the caller explicitly allowed missing repos.
    it.skipIf(ALLOW_MISSING)('TradeWise frontend (tsconfig + installed typescript) is present', () => {
      expect.fail(
        `${PRIMARY}/${FRONTEND} tsconfig or node_modules/typescript not found (set TSC_MCP_SMOKE_ALLOW_MISSING=1 to skip)`,
      );
    });
    return;
  }

  let baseline: { status: string; head: string; worktrees: string } | undefined;
  let wt: string | undefined;
  let hooksDir: string | undefined;
  let stateDir: string | undefined;
  let rt: Runtime | undefined;
  let ws = '';
  let preview: EditPreview | undefined;
  let applied: ApplyResult | undefined;
  let hashesBefore = new Map<string, string>();
  const savedEnv = { state: process.env.TS_MCP_STATE_DIR, readonly: process.env.TS_MCP_READONLY };
  let tornDown = false;

  const inWt = (rel: string): string => join(wt!, rel);
  const relToWt = (abs: string): string => slash(relative(wt!, abs));

  // Idempotent: the last test calls it (so it can assert the primary afterwards); afterAll calls it
  // again as the safety net for a run that failed part-way.
  function teardown(): void {
    if (tornDown) return;
    tornDown = true;
    try {
      rt?.dispose();
    } finally {
      try {
        if (wt) {
          // Junctions go FIRST, each verified to be a link, so no recursive delete below can ever
          // descend into the primary's node_modules/.next.
          for (const name of JUNCTIONS) {
            const link = join(wt, FRONTEND, name);
            let isLink = false;
            try {
              isLink = lstatSync(link).isSymbolicLink();
            } catch {
              continue; // never created
            }
            if (!isLink) throw new Error(`${link} is not a junction; refusing to delete through it`);
            try {
              unlinkSync(link);
            } catch (e) {
              if ((e as NodeJS.ErrnoException).code !== 'EPERM') throw e;
              rmdirSync(link);
            }
          }
          try {
            git(PRIMARY, ['worktree', 'remove', '--force', wt]);
          } finally {
            rmSync(wt, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
            git(PRIMARY, ['worktree', 'prune']);
          }
        }
      } finally {
        if (hooksDir) rmSync(hooksDir, { recursive: true, force: true });
        if (stateDir) rmSync(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
        if (savedEnv.state === undefined) delete process.env.TS_MCP_STATE_DIR;
        else process.env.TS_MCP_STATE_DIR = savedEnv.state;
        if (savedEnv.readonly === undefined) delete process.env.TS_MCP_READONLY;
        else process.env.TS_MCP_READONLY = savedEnv.readonly;
      }
    }
  }

  beforeAll(async () => {
    // A crashed earlier run may have left a stale worktree registration; prune only (never a
    // recursive sweep of %TEMP%).
    git(PRIMARY, ['worktree', 'prune']);
    baseline = {
      status: status(PRIMARY),
      head: git(PRIMARY, ['rev-parse', 'HEAD']).trim(),
      worktrees: git(PRIMARY, ['worktree', 'list', '--porcelain']),
    };

    wt = realpathSync.native(mkdtempSync(join(tmpdir(), 'tsc-mcp-l5-')));
    // An empty hooks dir: the checkout must not run the target repo's post-checkout hooks.
    hooksDir = mkdtempSync(join(tmpdir(), 'tsc-mcp-l5-hooks-'));
    git(PRIMARY, ['-c', `core.hooksPath=${hooksDir}`, 'worktree', 'add', '--quiet', '--detach', wt, 'HEAD']);

    for (const name of JUNCTIONS) {
      symlinkSync(join(PRIMARY, FRONTEND, name), inWt(join(FRONTEND, name)), 'junction');
    }
    copyFileSync(join(PRIMARY, FRONTEND, 'next-env.d.ts'), inWt(join(FRONTEND, 'next-env.d.ts')));
    expect(status(wt), 'the grafted worktree starts clean (grafts are gitignored)').toBe('');

    stateDir = mkdtempSync(join(tmpdir(), 'tsc-mcp-l5-state-'));
    process.env.TS_MCP_STATE_DIR = stateDir;
    delete process.env.TS_MCP_READONLY;
    rt = new Runtime(createApplyIo);
    ws = (await rt.load(slash(inWt(join(FRONTEND, 'tsconfig.json'))))).workspaceId;
  }, HOOK_TIMEOUT);

  afterAll(() => teardown(), HOOK_TIMEOUT);

  it(
    `previews ${OLD_NAME} -> ${NEW_NAME} across ${EXPECTED_AFFECTED} files, none behind a junction`,
    async () => {
      const file = inWt(TARGET_FILE);
      const text = readFileSync(file, 'utf8');
      const at = text.indexOf(DECLARATION);
      // Loud by design: the target moved or was renamed upstream; re-pick it rather than skip.
      expect(at, `${DECLARATION} not found in ${TARGET_FILE}; the layer-5 target moved`).toBeGreaterThanOrEqual(0);

      preview = await rt!.renamePreview({
        workspaceId: ws,
        file: slash(file),
        position: at + 'export function '.length,
        newName: NEW_NAME,
      });
      const affected = preview.affectedFiles.map(slash);
      // Mandatory write-through guard: a file reached via a junction would be the PRIMARY's file.
      expect(affected.filter((f) => /\/(node_modules|\.next)\//.test(f))).toEqual([]);
      expect(affected.length).toBe(EXPECTED_AFFECTED);
      for (const f of affected) expect(relToWt(f).startsWith('..'), `${f} is inside the worktree`).toBe(false);
      hashesBefore = new Map(affected.map((f) => [f, hashContent(readFileSync(f, 'utf8'))]));
    },
    HOOK_TIMEOUT,
  );

  it(
    'applies: the new name is on disk, no diagnostic is added, and git sees exactly the affected files',
    async () => {
      expect(preview, 'the preview test staged an edit').toBeDefined();
      applied = await rt!.renameApply({ workspaceId: ws, editId: preview!.editId });
      expect(readFileSync(inWt(TARGET_FILE), 'utf8')).toContain(`export function ${NEW_NAME}(`);
      // Only the delta: the worktree is committed HEAD over the primary's installed deps, so an
      // absolute diagnostic count is the repo's business, not this test's.
      expect(applied.diagnosticsDelta?.added).toEqual([]);
      const changed = git(wt!, ['diff', '--name-only']).split('\n').filter(Boolean);
      expect(sorted(changed)).toEqual(sorted(preview!.affectedFiles.map((f) => relToWt(slash(f)))));
    },
    HOOK_TIMEOUT,
  );

  it(
    'reverts: the worktree is clean and every affected file hashes as it did before the apply',
    async () => {
      expect(applied, 'the apply test committed an edit').toBeDefined();
      await rt!.revertLast({ workspaceId: ws });
      expect(status(wt!)).toBe('');
      for (const [f, h] of hashesBefore) expect(hashContent(readFileSync(f, 'utf8')), f).toBe(h);
    },
    HOOK_TIMEOUT,
  );

  it(
    'tears down and leaves the primary checkout exactly as it found it',
    () => {
      const worktreePath = wt!;
      teardown();
      expect(existsSync(worktreePath), 'the disposable worktree is gone').toBe(false);
      expect(status(PRIMARY)).toBe(baseline!.status);
      expect(git(PRIMARY, ['rev-parse', 'HEAD']).trim()).toBe(baseline!.head);
      expect(git(PRIMARY, ['worktree', 'list', '--porcelain'])).toBe(baseline!.worktrees);
      // The junction targets survived the teardown.
      for (const name of JUNCTIONS) expect(existsSync(join(PRIMARY, FRONTEND, name)), name).toBe(true);
      expect(existsSync(join(PRIMARY, FRONTEND, 'node_modules/typescript/package.json'))).toBe(true);
    },
    HOOK_TIMEOUT,
  );
});

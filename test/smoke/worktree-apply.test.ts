import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { once } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import * as childProcess from 'node:child_process';

vi.mock('node:child_process', { spy: true });
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { Runtime } from '../../src/host/runtime.js';
import { createApplyIo } from '../../src/tools/apply-io.js';
import { applyChanges } from '../../src/core/splice.js';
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

const PRIMARY = 'D:/TradeWise';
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
  return childProcess.execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}
const status = (dir: string): string => git(dir, ['status', '--porcelain=v1', '--untracked-files=all']);
const slash = (p: string): string => p.replace(/\\/g, '/');
const sorted = (xs: string[]): string[] => [...xs].sort();

type TeardownState = { workers: ChildProcess[]; primary: string; wt: string | undefined; stateDir: string | undefined; rt: Runtime | undefined; savedEnv: { state: string | undefined; readonly: string | undefined }; baseline: { status: string; head: string; worktrees: string } | undefined; dependencies: { link: string; target: string; marker: string | undefined; bytes: Buffer | undefined }[] };

async function teardownOwnedFixture(state: TeardownState): Promise<void> {
  const { primary, wt, stateDir, rt, savedEnv, baseline, dependencies } = state;
  const failures: unknown[] = [];
  const attempt = (action: () => void): void => { try { action(); } catch (error) { failures.push(error); } };
  const workerExits = state.workers.map(worker => worker.exitCode !== null || worker.signalCode !== null ? Promise.resolve() : once(worker, 'exit'));
  attempt(() => rt?.dispose());
  const settled = await Promise.allSettled(workerExits);
  for (const result of settled) if (result.status === 'rejected') failures.push(result.reason);
  if (wt) {
    let safe = true;
    for (const { link, target } of dependencies) {
      attempt(() => {
        let stat;
        try { stat = lstatSync(link); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return; safe = false; throw error; }
        let matches = false;
        try { matches = stat.isSymbolicLink() && realpathSync.native(link) === target; } catch (error) { safe = false; throw error; }
        if (!matches) { safe = false; throw new Error(link + ' is not the owned graft; retaining checkout'); }
        try { unlinkSync(link); } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EPERM') { safe = false; throw error; }
          try { rmdirSync(link); } catch (cause) { safe = false; throw cause; }
        }
      });
    }
    if (safe) attempt(() => {
      try { git(primary, ['worktree', 'remove', '--force', wt]); } catch (cause) {
        throw new Error('Retained checkout and registration ' + wt + ': ' + String(cause), { cause });
      }
    });
  }
  attempt(() => { if (stateDir) rmSync(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });
  if (savedEnv.state === undefined) delete process.env.TS_MCP_STATE_DIR; else process.env.TS_MCP_STATE_DIR = savedEnv.state;
  if (savedEnv.readonly === undefined) delete process.env.TS_MCP_READONLY; else process.env.TS_MCP_READONLY = savedEnv.readonly;
  // Collect all observations before asserting: a removal refusal must not suppress primary checks.
  let head: string | undefined; let currentStatus: string | undefined; let worktrees: string | undefined;
  attempt(() => { head = git(primary, ['rev-parse', 'HEAD']).trim(); });
  attempt(() => { currentStatus = status(primary); });
  attempt(() => { worktrees = git(primary, ['worktree', 'list', '--porcelain']); });
  for (const d of dependencies) attempt(() => {
    expect(realpathSync.native(d.target)).toBe(d.target);
    if (d.marker !== undefined) expect(readFileSync(d.marker)).toEqual(d.bytes);
  });
  if (baseline) {
    attempt(() => expect(head).toBe(baseline.head));
    attempt(() => expect(currentStatus).toBe(baseline.status));
    attempt(() => {
      const entries = worktrees!.split('\n\n').filter(Boolean);
      const own = entries.filter(entry => entry.startsWith('worktree ' + slash(wt ?? '') + '\n'));
      const others = entries.filter(entry => !own.includes(entry));
      expect(others).toEqual(baseline.worktrees.split('\n\n').filter(Boolean));
      if (failures.length === 0) { expect(own).toEqual([]); if (wt) expect(existsSync(wt)).toBe(false); }
      else if (wt && existsSync(wt)) expect(own).toHaveLength(1);
    });
  }
  if (failures.length) throw new AggregateError(failures, failures.map(String).join('\n'));
}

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
  let stateDir: string | undefined;
  let rt: Runtime | undefined;
  const workers: ChildProcess[] = [];
  let forkSpy: ReturnType<typeof vi.spyOn> | undefined;
  let ws = '';
  let preview: EditPreview | undefined;
  let applied: ApplyResult | undefined;
  let hashesBefore = new Map<string, string>();
  const expectedAfter = new Map<string, Buffer>();
  const dependencies: TeardownState['dependencies'] = [];
  const savedEnv = { state: process.env.TS_MCP_STATE_DIR, readonly: process.env.TS_MCP_READONLY };
  let tornDown = false;

  const inWt = (rel: string): string => join(wt!, rel);
  const relToWt = (abs: string): string => slash(relative(wt!, abs));

  // Idempotent: the last test calls it (so it can assert the primary afterwards); afterAll calls it
  // again as the safety net for a run that failed part-way.
  async function teardown(): Promise<void> {
    if (tornDown) return;
    tornDown = true;
    await teardownOwnedFixture({ workers, primary: PRIMARY, wt, stateDir, rt, savedEnv, baseline, dependencies });
  }

  function guardPreview(candidate: EditPreview, expected: readonly string[]): void {
    const seen = new Set<string>();
    expect(sorted(candidate.affectedFiles.map(relToWt))).toEqual(sorted([...expected]));
    expect(candidate.fileChanges.map(change => change.fileName)).toEqual(candidate.affectedFiles);
    for (const file of candidate.affectedFiles) {
      const lexical = relative(wt!, file); const physical = realpathSync.native(file);
      const actual = relative(realpathSync.native(wt!), physical);
      expect(isAbsolute(lexical) || lexical.startsWith('..')).toBe(false);
      expect(isAbsolute(actual) || actual.startsWith('..')).toBe(false);
      expect(lstatSync(file).isFile() && !lstatSync(file).isSymbolicLink()).toBe(true);
      expect(seen.has(slash(physical).toLowerCase())).toBe(false); seen.add(slash(physical).toLowerCase());
      expect(git(wt!, ['ls-files', '--error-unmatch', '--', relToWt(file)]).trim()).toBe(relToWt(file));
      for (const dependency of dependencies) {
        for (const forbidden of [dependency.link, dependency.target]) {
          const from = relative(forbidden, physical);
          expect(from === '' || (!from.startsWith('..') && !isAbsolute(from)), file + ' must not reach a dependency graft').toBe(false);
        }
      }
    }
  }

  beforeAll(async () => {
    baseline = {
      status: status(PRIMARY),
      head: git(PRIMARY, ['rev-parse', 'HEAD']).trim(),
      worktrees: git(PRIMARY, ['worktree', 'list', '--porcelain']),
    };

    wt = realpathSync.native(mkdtempSync(join(tmpdir(), 'tsc-mcp-l5-')));
    // Normal hooks remain active. A present post-checkout hook requires an explicit safety review.
    const hook = git(PRIMARY, ['rev-parse', '--git-path', 'hooks/post-checkout']).trim();
    const effectiveHook = isAbsolute(hook) ? hook : resolve(PRIMARY, hook);
    expect(existsSync(effectiveHook), 'effective post-checkout hook must be reviewed before isolated checkout creation: ' + effectiveHook).toBe(false);
    expect(realpathSync.native(PRIMARY).replaceAll('\\', '/')).toBe(PRIMARY);
    expect(baseline.status, 'TradeWise must be clean before isolated writes').toBe('');
    for (const name of JUNCTIONS) {
      const target = realpathSync.native(join(PRIMARY, FRONTEND, name));
      const marker = name === 'node_modules' ? join(target, 'typescript/package.json') : undefined;
      dependencies.push({ link: join(wt, FRONTEND, name), target, marker, bytes: marker ? readFileSync(marker) : undefined });
    }
    for (const target of [TARGET_FILE, 'frontend/src/lib/format/__tests__/index.test.ts', 'frontend/src/app/backtests/test-cases/page.tsx']) {
      const file = join(PRIMARY, target);
      expect(lstatSync(file).isFile() && !lstatSync(file).isSymbolicLink()).toBe(true);
      expect(relative(realpathSync.native(PRIMARY), realpathSync.native(file)).startsWith('..')).toBe(false);
      expect(git(PRIMARY, ['ls-files', '--error-unmatch', '--', target]).trim()).toBe(target);
    }
    expect(readFileSync(join(PRIMARY, TARGET_FILE), 'utf8')).toContain(DECLARATION);
    // Recheck immediately before the one real worktree creation.
    expect(status(PRIMARY)).toBe(baseline.status);
    expect(git(PRIMARY, ['rev-parse', 'HEAD']).trim()).toBe(baseline.head);
    expect(git(PRIMARY, ['worktree', 'list', '--porcelain'])).toBe(baseline.worktrees);
    git(PRIMARY, ['worktree', 'add', '--quiet', '--detach', wt, 'HEAD']);

    for (const name of JUNCTIONS) {
      symlinkSync(join(PRIMARY, FRONTEND, name), inWt(join(FRONTEND, name)), 'junction');
    }
    copyFileSync(join(PRIMARY, FRONTEND, 'next-env.d.ts'), inWt(join(FRONTEND, 'next-env.d.ts')));
    expect(status(wt), 'the grafted worktree starts clean (grafts are gitignored)').toBe('');

    stateDir = mkdtempSync(join(tmpdir(), 'tsc-mcp-l5-state-'));
    process.env.TS_MCP_STATE_DIR = stateDir;
    delete process.env.TS_MCP_READONLY;
    const realFork = (await vi.importActual<typeof import('node:child_process')>('node:child_process')).fork;
    forkSpy = vi.spyOn(childProcess, 'fork').mockImplementation((...args) => { const worker = realFork(...args); workers.push(worker); return worker; });
    rt = new Runtime(createApplyIo);
    ws = (await rt.load(slash(inWt(join(FRONTEND, 'tsconfig.json'))))).workspaceId;
  }, HOOK_TIMEOUT);

  afterAll(async () => { try { await teardown(); } finally { forkSpy?.mockRestore(); } }, HOOK_TIMEOUT);

  it(
    `previews ${OLD_NAME} -> ${NEW_NAME} across ${EXPECTED_AFFECTED} files, none behind a junction`,
    async () => {
      const file = inWt(TARGET_FILE);
      const text = readFileSync(file, 'utf8');
      const at = text.indexOf(DECLARATION);
      // Loud by design: the target moved or was renamed upstream; re-pick it rather than skip.
      expect(at, `${DECLARATION} not found in ${TARGET_FILE}; the layer-5 target moved`).toBeGreaterThanOrEqual(0);

      const candidate = await rt!.renamePreview({
        workspaceId: ws,
        file: slash(file),
        position: at + 'export function '.length,
        newName: NEW_NAME,
      });
      guardPreview(candidate, [TARGET_FILE, 'frontend/src/lib/format/__tests__/index.test.ts', 'frontend/src/app/backtests/test-cases/page.tsx']);
      const affected = candidate.affectedFiles.map(slash);
      // Mandatory write-through guard: a file reached via a junction would be the PRIMARY's file.
      expect(affected.filter((f) => /\/(node_modules|\.next)\//.test(f))).toEqual([]);
      expect(affected.length).toBe(EXPECTED_AFFECTED);
      for (const f of affected) expect(relToWt(f).startsWith('..'), `${f} is inside the worktree`).toBe(false);
      hashesBefore = new Map(affected.map((f) => [f, hashContent(readFileSync(f, 'utf8'))]));
      for (const change of candidate.fileChanges) {
        const before = readFileSync(change.fileName, 'utf8');
        const bom = before.startsWith('\uFEFF') ? '\uFEFF' : '';
        expectedAfter.set(slash(change.fileName), Buffer.from(bom + applyChanges(before.slice(bom.length), change.textChanges)));
      }
      preview = candidate; // Only a fully guarded preview can reach the following apply case.
    },
    HOOK_TIMEOUT,
  );

  it(
    'applies: the new name is on disk, no diagnostic is added, and git sees exactly the affected files',
    async () => {
      expect(preview, 'the preview test staged an edit').toBeDefined();
      applied = await rt!.renameApply({ workspaceId: ws, editId: preview!.editId });
      expect(readFileSync(inWt(TARGET_FILE), 'utf8')).toContain(`export function ${NEW_NAME}(`);
      for (const [file, bytes] of expectedAfter) expect(readFileSync(file), file).toEqual(bytes);
      expect(applied.diagnosticsDelta).not.toBeNull();
      expect(applied.warnings).toEqual([]);
      expect(sorted(applied.files.map(relToWt))).toEqual(sorted(preview!.affectedFiles.map(relToWt)));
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

  it.each([
    ['format_document', ''],
    ['format_range', ''],
    ['refactor', 'refactor.rewrite.function.returnType'],
    ['extract_method', 'function_scope_0'],
    ['extract_variable', 'constant_scope_0'],
    ['add_import', 'HealthCheck, HealthReport'],
    ['code_fix', ''],
    ['fix_all', ''],
    ['organize_imports', 'HealthCheck, SecurityListItem'],
    ['remove_unused_imports', 'SecurityListItem, HealthCheck'],
  ] as const)('%s previews, applies and reverts the exact isolated real-repo edit', async (operation, survivors) => {
    expect(status(wt!)).toBe('');
    const file = inWt(TARGET_FILE);
    const original = readFileSync(file);
    const originalText = original.toString('utf8');
    const bom = originalText.startsWith('\uFEFF') ? '\uFEFF' : '';
    const body = originalText.slice(bom.length);
    const nl = body.includes('\r\n') ? '\r\n' : '\n';
    const importPrefix = 'export type TscMcpImportProbe = HealthCheck | ';
    const probe = operation === 'add_import' ? importPrefix + 'HealthReport;' + nl :
      'export type TscMcpImportCleanupProbe = SecurityListItem | HealthCheck;' + nl;
    const declaration = 'const tscMcpGreeting = 1;' + nl;
    const prefix = 'export const tscMcpFixProbe = [tscMcpGreetin, ';
    const spelling = operation === 'code_fix' || operation === 'fix_all';
    const refactor = operation === 'refactor' || operation === 'extract_method' || operation === 'extract_variable';
    const fn = ['export function tscMcpProbe() {', '    return 1 + 2;', '}', ''].join(nl);
    const formatting = operation === 'format_document' || operation === 'format_range';
    const formatted = bom + fn + (operation === 'format_range' ? body : '');
    const seed = formatting ? formatted.replace('    return', 'return') : refactor ? bom + fn + body : spelling
      ? bom + declaration + prefix + 'tscMcpGreting];' + nl + body
      : operation === 'add_import' ? bom + 'import type { HealthCheck } from "../api/types";' + nl + probe + body
      : bom + 'import type { SecurityListItem, HealthCheck, HealthReport } from "../api/types";' + nl + probe + body;
    // Guard the tracked seed destination with the same lexical/physical/graft checks before writing.
    const guardSeed = () => guardPreview({ editId: '', workspaceId: ws, affectedFiles: [file], fileChanges: [{ fileName: file, textChanges: [] }], preconditions: {}, diff: '', diagnosticsBefore: [] }, [TARGET_FILE]);
    guardSeed();
    try {
      writeFileSync(file, seed);
      const seededBytes = readFileSync(file); const seededHash = hashContent(seed); const seededStatus = status(wt!);
      await rt!.supervisor.request(ws, { kind: 'invalidate', fileNames: [file] });
      let candidate: EditPreview;
      if (formatting) {
        const range = { start: { line: 2, character: 1 }, end: { line: 3, character: 1 } };
        candidate = await rt!.formatPreview(operation, { workspaceId: ws, file, ...(operation === 'format_range' && { range }) });
      } else if (refactor) {
        const at = operation === 'refactor' ? { line: 1, text: 'tscMcpProbe' } :
          { range: { start: { line: 2, character: 12 }, end: { line: 2, character: 17 } } };
        const request = { workspaceId: ws, file, ...at };
        const discovery = await rt!.refactorPreview(operation, request);
        if (!('actions' in discovery)) throw new Error('Expected refactor candidates');
        const matches = discovery.actions.filter(a => operation === 'refactor' ? a.kind === survivors : a.actionName === survivors);
        expect(matches).toHaveLength(1);
        const selected = await rt!.refactorPreview(operation, { ...request, actionId: matches[0]!.actionId });
        if (!('editId' in selected)) throw new Error('Expected a selected refactor');
        candidate = selected;
      } else if (spelling) {
        const location = { workspaceId: ws, file, line: 2, code: 2552, text: 'tscMcpGreting' };
        const { result } = await rt!.query<{ fixes: { fixName: string; actionId: string }[] }>('diagnosticDetails', location);
        const { fixName, actionId } = result.fixes.find(f => f.fixName === 'spelling')!;
        const request = { ...location, character: prefix.length + 1, fixName, actionId };
        const selected = operation === 'fix_all' ? await rt!.fixAllPreview(request) : await rt!.codeFixPreview(request);
        if (!('editId' in selected)) throw new Error('Expected a selected code fix');
        candidate = selected;
      } else if (operation === 'add_import') {
        const location = { workspaceId: ws, file, line: 2, character: importPrefix.length + 1, code: 2304, text: 'HealthReport' };
        const discovery = await rt!.addImportPreview(location);
        if (!('fixes' in discovery)) throw new Error('Expected import candidates');
        const matches = discovery.fixes.filter(f => f.moduleSpecifier === '../api/types' && f.importedName === 'HealthReport');
        expect(matches).toMatchObject([{ typeOnly: true, importForm: 'named' }]);
        const selected = await rt!.addImportPreview({ ...location, actionId: matches[0]!.actionId });
        if (!('editId' in selected)) throw new Error('Expected a selected import');
        candidate = selected;
      } else {
        candidate = operation === 'organize_imports'
          ? await rt!.organizeImportsPreview({ workspaceId: ws, file })
          : await rt!.removeUnusedImportsPreview({ workspaceId: ws, file });
      }
      guardPreview(candidate, [TARGET_FILE]);
      const expected = formatting ? formatted : operation === 'refactor' ? bom + fn.replace('() {', '(): number {') + body
        : operation === 'extract_method' ? bom + fn.replace('1 + 2;', [
          'newFunction();', '', '    function newFunction() {', '        return 1 + 2;', '    }',
        ].join(nl)) + body
        : operation === 'extract_variable' ? bom + fn.replace('return 1 + 2;', 'const newLocal = 1 + 2;' + nl + '    return newLocal;') + body
        : spelling ? bom + declaration + (operation === 'fix_all' ? prefix.replace('Greetin,', 'Greeting,') : prefix) + 'tscMcpGreeting];' + nl + body
        : bom + 'import type { ' + survivors + ' } from "../api/types";' + nl + probe + body;
      expect(applyChanges(seed.slice(bom.length), candidate.fileChanges[0]!.textChanges)).toBe(expected.slice(bom.length));
      const args = { workspaceId: ws, editId: candidate.editId };
      const result = formatting ? await rt!.formatApply(operation, args)
        : refactor ? await rt!.refactorApply(operation, args)
        : operation === 'fix_all' ? await rt!.fixAllApply(args)
        : operation === 'code_fix' ? await rt!.codeFixApply(args)
        : operation === 'add_import' ? await rt!.addImportApply(args)
        : operation === 'organize_imports' ? await rt!.organizeImportsApply(args) : await rt!.removeUnusedImportsApply(args);
      if (formatting) expect(result.diagnosticsDelta?.removed).toEqual([]);
      if (operation === 'add_import') expect(result.diagnosticsDelta?.removed).toMatchObject([{ code: 2304 }]);
      if (operation === 'fix_all') expect(result.diagnosticsDelta?.removed).toMatchObject([{ code: 2552 }, { code: 2552 }]);
      if (operation === 'code_fix') expect(result.diagnosticsDelta?.removed).toMatchObject([{ code: 2552 }]);
      expect(result.files.map(relToWt)).toEqual([TARGET_FILE]);
      expect(result.diagnosticsDelta).not.toBeNull(); expect(result.diagnosticsDelta?.added).toEqual([]); expect(result.warnings).toEqual([]);
      expect(readFileSync(file)).toEqual(Buffer.from(expected));
      expect(git(wt!, ['diff', '--name-only']).trim()).toBe(TARGET_FILE);
      await rt!.revertBySequence({ workspaceId: ws, sequence: result.sequence });
      expect(readFileSync(file)).toEqual(seededBytes); expect(hashContent(readFileSync(file, 'utf8'))).toBe(seededHash); expect(status(wt!)).toBe(seededStatus);
    } finally {
      guardSeed();
      writeFileSync(file, original);
      await rt!.supervisor.request(ws, { kind: 'invalidate', fileNames: [file] });
    }
    expect(readFileSync(file)).toEqual(original); expect(status(wt!)).toBe('');
  }, HOOK_TIMEOUT);

  it(
    'tears down and leaves the primary checkout exactly as it found it',
    async () => {
      const worktreePath = wt!;
      await teardown();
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


describe('layer 5 teardown safety', () => {
  it('retains the owned checkout and registration when git worktree remove fails', async () => {
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'tsc-mcp-l5-safety-')));
    const primary = join(root, 'primary');
    const wt = join(root, 'checkout');
    const stateDir = join(root, 'state');
    const savedEnv = { state: process.env.TS_MCP_STATE_DIR, readonly: process.env.TS_MCP_READONLY };
    const original = (await vi.importActual<typeof import('node:child_process')>('node:child_process')).execFileSync;
    let spy: ReturnType<typeof vi.spyOn> | undefined;
    const events: string[] = [];
    const dependencies: TeardownState['dependencies'] = [];
    let retainedError: unknown;
    mkdirSync(primary); mkdirSync(stateDir);
    try {
      git(primary, ['init', '--quiet']);
      writeFileSync(join(primary, 'tracked.ts'), 'export const marker = 1;\n');
      git(primary, ['add', 'tracked.ts']);
      git(primary, ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'fixture']);
      const baseline = { status: status(primary), head: git(primary, ['rev-parse', 'HEAD']).trim(), worktrees: git(primary, ['worktree', 'list', '--porcelain']) };
      git(primary, ['worktree', 'add', '--quiet', '--detach', wt, 'HEAD']);
      const trackedBytes = readFileSync(join(wt, 'tracked.ts'));
      mkdirSync(join(wt, FRONTEND));
      for (const name of JUNCTIONS) {
        const target = join(root, name); mkdirSync(target);
        const marker = join(target, 'sentinel'); const bytes = Buffer.from(name); writeFileSync(marker, bytes);
        const link = join(wt, FRONTEND, name); symlinkSync(target, link, 'junction');
        dependencies.push({ link, target: realpathSync.native(target), marker, bytes });
      }
      for (const path of [primary, wt, stateDir, ...dependencies.map(d => d.target)]) {
        expect(isAbsolute(path)).toBe(true);
        expect(relative(root, realpathSync.native(path))).not.toMatch(/^\.\.|^[A-Za-z]:/);
      }
      for (const d of dependencies) expect(realpathSync.native(d.link)).toBe(d.target);
      const registeredWorktrees = git(primary, ['worktree', 'list', '--porcelain']);
      process.env.TS_MCP_STATE_DIR = stateDir; process.env.TS_MCP_READONLY = '1';
      spy = vi.spyOn(childProcess, 'execFileSync').mockImplementation(((command: string, args: string[], options: object) => {
        if (command !== 'git' || args[0] !== '-C' || args[1] !== primary) throw new Error('unsafe synthetic command');
        const action = args.slice(2).join(' '); events.push(action);
        if (action === 'worktree remove --force ' + wt) throw new Error('injected fixture git worktree remove refusal');
        return original(command, args, options);
      }) as typeof childProcess.execFileSync);
      try { await teardownOwnedFixture({ workers: [], primary, wt, stateDir, rt: undefined, savedEnv, baseline, dependencies }); } catch (error) { retainedError = error; }
      const teardownEvents = [...events];
      spy.mockRestore(); spy = undefined;
      const afterWorktrees = git(primary, ['worktree', 'list', '--porcelain']);
      expect.soft(existsSync(join(wt, 'tracked.ts')), 'retains tracked checkout bytes after refusal').toBe(true);
      if (existsSync(join(wt, 'tracked.ts'))) expect.soft(readFileSync(join(wt, 'tracked.ts'))).toEqual(trackedBytes);
      expect.soft(afterWorktrees).toContain('worktree ' + slash(wt));
      expect.soft(afterWorktrees).toBe(registeredWorktrees);
      for (const d of dependencies) { expect.soft(realpathSync.native(d.target)).toBe(d.target); expect.soft(readFileSync(d.marker!)).toEqual(d.bytes); }
      expect.soft(process.env.TS_MCP_STATE_DIR === savedEnv.state).toBe(true);
      expect.soft(process.env.TS_MCP_READONLY === savedEnv.readonly).toBe(true);
      const refusedAt = teardownEvents.indexOf('worktree remove --force ' + wt);
      for (const action of ['rev-parse HEAD', 'status --porcelain=v1 --untracked-files=all', 'worktree list --porcelain']) expect.soft(teardownEvents.indexOf(action)).toBeGreaterThan(refusedAt);
      expect.soft(status(primary)).toBe(baseline.status);
      expect.soft(git(primary, ['rev-parse', 'HEAD']).trim()).toBe(baseline.head);
      expect.soft(afterWorktrees.split('\n\n').filter(Boolean)).toEqual([...baseline.worktrees.split('\n\n').filter(Boolean), expect.stringContaining('worktree ' + slash(wt))]);
      expect.soft(String(retainedError)).toContain('injected fixture git worktree remove refusal');
      expect.soft(String(retainedError)).toContain(wt);
      expect.soft(teardownEvents).not.toContain('worktree prune');
    } finally {
      spy?.mockRestore();
      if (savedEnv.state === undefined) delete process.env.TS_MCP_STATE_DIR; else process.env.TS_MCP_STATE_DIR = savedEnv.state;
      if (savedEnv.readonly === undefined) delete process.env.TS_MCP_READONLY; else process.env.TS_MCP_READONLY = savedEnv.readonly;
      for (const d of dependencies) {
        if (existsSync(d.link)) { if (!lstatSync(d.link).isSymbolicLink() || realpathSync.native(d.link) !== d.target) throw new Error('refusing unknown fixture graft'); unlinkSync(d.link); }
      }
      const registrations = git(primary, ['worktree', 'list', '--porcelain']);
      if (registrations.includes('worktree ' + slash(wt) + '\n')) git(primary, ['worktree', 'remove', '--force', wt]);
      if (git(primary, ['worktree', 'list', '--porcelain']).includes('worktree ' + slash(wt) + '\n')) throw new Error('retained synthetic registration');
      if (!relative(realpathSync.native(tmpdir()), realpathSync.native(root)).startsWith('tsc-mcp-l5-safety-')) throw new Error('unsafe fixture root');
      rmSync(root, { recursive: true, force: true });
    }
  });
});

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { initState, projectsOf, refreshProjects, type WorkerState } from '../src/worker/context.js';
import { RACE_MARGIN_MS, readConfigTracked } from '../src/compiler/config-inputs.js';
import { resolveTypeScript } from '../src/compiler/resolve-typescript.js';
import type { TsModule, TsSys } from '../src/compiler/ts-types.js';
import { normalizePath, pathKey } from '../src/core/paths.js';

// Fan-out requests call refreshProjects on every request. It must re-parse a tsconfig only when a
// stat says its inputs changed, yet still see every change that can alter the project's node.
let root: string;
let state: WorkerState;
let parses = 0;

// A stamp newer than the read's start (minus RACE_MARGIN_MS) is deliberately distrusted, so a test
// asserting "no re-read" first lets the disk state age past that margin.
const settle = () => new Promise((r) => setTimeout(r, RACE_MARGIN_MS * 2));

async function load(): Promise<void> {
  await settle();
  state = initState(join(root, 'tsconfig.json'), 'ws-refresh-cost');
  state.ts = new Proxy(state.ts, {
    get(target, prop, receiver) {
      const v = Reflect.get(target, prop, receiver);
      if (prop !== 'parseJsonConfigFileContent') return v;
      return (...args: unknown[]) => {
        parses++;
        return (v as (...a: unknown[]) => unknown)(...args);
      };
    },
  });
  projectsOf(state);
  parses = 0;
}

function trackingWithDirectory(ts: TsModule, readDirectory: TsSys['readDirectory']) {
  const sys = { ...ts.sys, readDirectory };
  return readConfigTracked(new Proxy(ts, { get: (t, p, r) => (p === 'sys' ? sys : Reflect.get(t, p, r)) }));
}

const fileKeys = () => projectsOf(state).flatMap((p) => p.node.fileNames.map(pathKey));
const has = (rel: string) => fileKeys().includes(pathKey(join(root, rel)));

beforeEach(() => {
  root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-rc-'));
  cpSync(resolve('test/fixtures/flat'), root, { recursive: true });
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('refreshProjects re-reads a tsconfig only when its inputs changed', () => {
  it('repeat refreshes with no disk change parse nothing (the build seeds the inputs)', async () => {
    await load();
    refreshProjects(state);
    refreshProjects(state);
    expect(parses).toBe(0);
  });

  it('editing a source file (content only) parses nothing: it cannot change the file set', async () => {
    await load();
    writeFileSync(join(root, 'src/index.ts'), `${readFileSync(join(root, 'src/index.ts'), 'utf8')}\n// edit\n`);
    refreshProjects(state);
    expect(parses).toBe(0);
  });

  it('a new file in a pre-existing .ts-less subdirectory joins the file set on the next refresh', async () => {
    mkdirSync(join(root, 'src/empty/deeper'), { recursive: true });
    await load();
    writeFileSync(join(root, 'src/empty/deeper/fresh.ts'), 'export const fresh = 1;\n');
    await settle();
    refreshProjects(state);
    expect(parses).toBe(1);
    expect(has('src/empty/deeper/fresh.ts')).toBe(true);
    parses = 0;
    refreshProjects(state);
    expect(parses).toBe(0);
  });

  it('a deleted file leaves the file set', async () => {
    writeFileSync(join(root, 'src/doomed.ts'), 'export const doomed = 1;\n');
    await load();
    expect(has('src/doomed.ts')).toBe(true);
    rmSync(join(root, 'src/doomed.ts'));
    refreshProjects(state);
    expect(has('src/doomed.ts')).toBe(false);
  });

  it('a tsconfig broken then repaired enters and then leaves `failed`', async () => {
    await load();
    const good = readFileSync(join(root, 'tsconfig.json'), 'utf8');
    writeFileSync(join(root, 'tsconfig.json'), '{ this is not json');
    expect(refreshProjects(state).failed.map((f) => f.code)).toEqual(['InvalidTsconfig']);
    // still broken on a repeat refresh even though nothing changed since the failed read
    expect(refreshProjects(state).failed).toHaveLength(1);
    writeFileSync(join(root, 'src/while-broken.ts'), 'export const wb = 1;\n');
    writeFileSync(join(root, 'tsconfig.json'), good);
    expect(refreshProjects(state).failed).toEqual([]);
    expect(has('src/while-broken.ts')).toBe(true);
  });

  it('an edit to an `extends` base config is seen', async () => {
    mkdirSync(join(root, 'extra'));
    writeFileSync(join(root, 'extra/more.ts'), 'export const more = 1;\n');
    const own = JSON.parse(readFileSync(join(root, 'tsconfig.json'), 'utf8'));
    writeFileSync(join(root, 'tsconfig.base.json'), JSON.stringify(own));
    writeFileSync(join(root, 'tsconfig.json'), '{ "extends": "./tsconfig.base.json" }');
    await load();
    expect(has('extra/more.ts')).toBe(false);
    writeFileSync(join(root, 'tsconfig.base.json'), JSON.stringify({ ...own, include: ['src', 'extra'] }));
    refreshProjects(state);
    expect(has('extra/more.ts')).toBe(true);
  });

  it('forwards a large literal include list and stamps each directory once through the final entry', () => {
    const include = Array<string>(149_999).fill('src/a.ts');
    include.push('tail/z.ts');
    const config = join(root, 'tsconfig.json');
    writeFileSync(config, JSON.stringify({ include }));
    const match = normalizePath(join(root, 'src/a.ts'));
    writeFileSync(match, 'export const a = 1;');
    let forwarded: readonly string[] | undefined;
    const read = trackingWithDirectory(resolveTypeScript(root).ts, (_path, _exts, _exclude, includes) => {
      forwarded = includes;
      return [match];
    });
    const { node, inputs } = read(config);
    expect(forwarded).toHaveLength(include.length);
    expect(forwarded?.every((spec, i) => spec === include[i])).toBe(true);
    expect(node.fileNames).toEqual([match]);
    expect(inputs.dirs.map(d => d.path)).toEqual([join(root, 'src'), join(root, 'tail')]);
  });

  it('a literal-file include that appears after load joins the file set', async () => {
    const own = JSON.parse(readFileSync(join(root, 'tsconfig.json'), 'utf8'));
    writeFileSync(join(root, 'tsconfig.json'), JSON.stringify({ ...own, include: ['src', 'late.ts'] }));
    await load();
    writeFileSync(join(root, 'late.ts'), 'export const late = 1;\n');
    refreshProjects(state);
    expect(has('late.ts')).toBe(true);
  });

  it('a new file inside a symlinked/junctioned include subdirectory is seen (links are followed)', async () => {
    mkdirSync(join(root, 'outside'));
    writeFileSync(join(root, 'outside/first.ts'), 'export const first = 1;\n');
    symlinkSync(join(root, 'outside'), join(root, 'src/linked'), 'junction');
    await load();
    expect(has('src/linked/first.ts')).toBe(true);
    writeFileSync(join(root, 'outside/second.ts'), 'export const second = 1;\n');
    refreshProjects(state);
    expect(has('src/linked/second.ts')).toBe(true);
  });

  it('a read racing a write is marked stale, and trusted once its inputs age past the margin', () => {
    // Deterministic under load: the write lands INSIDE the parse (from its directory walk), so it is
    // after the read began however late the scheduler runs us, and aging is done by backdating
    // mtimes rather than by sleeping.
    const ts = resolveTypeScript(root).ts;
    let racing = true;
    const read = trackingWithDirectory(ts, (...args) => {
      if (racing) writeFileSync(join(root, 'src/just-now.ts'), 'export const n = 1;\n');
      return ts.sys.readDirectory(...args);
    });
    const raced = read(join(root, 'tsconfig.json')).inputs;
    expect(raced.stale).toBe(true);

    racing = false;
    const past = new Date(Date.now() - 60_000);
    for (const p of [...raced.files.map((f) => f.path), ...raced.dirs.map((d) => d.path)]) utimesSync(p, past, past);
    expect(read(join(root, 'tsconfig.json')).inputs.stale).toBe(false);
  });
});

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SERVER_VERSION } from '../src/tools/server-info.js';
// @ts-expect-error -- plain .mjs script without a declaration file
import { runNpm } from './matrix/install.mjs';

// Publish metadata: the npm package and the Claude Code plugin manifests must agree with each other
// and ship only the compiled server. The global setup has already built dist/.
const root = fileURLToPath(new URL('../', import.meta.url));
const at = (rel: string): string => fileURLToPath(new URL(`../${rel}`, import.meta.url));
const json = (rel: string): any => JSON.parse(readFileSync(at(rel), 'utf8'));

const pkg = json('package.json');
const plugin = json('.claude-plugin/plugin.json');
const marketplace = json('.claude-plugin/marketplace.json');
const mcp = json('.claude-plugin/mcp.json');

describe('packaging: package.json is publishable', () => {
  it('is not private', () => {
    expect(pkg.private).toBeUndefined();
  });

  it('bin resolves to the compiled CLI with a node shebang', () => {
    expect(pkg.bin).toEqual({ [pkg.name]: 'dist/host/cli.js' });
    const cli = at(pkg.bin[pkg.name]);
    expect(existsSync(cli)).toBe(true);
    expect(readFileSync(cli, 'utf8').startsWith('#!/usr/bin/env node')).toBe(true);
  });

  it('declares MIT and ships the LICENSE text', () => {
    expect(pkg.license).toBe('MIT');
    expect(readFileSync(at('LICENSE'), 'utf8')).toMatch(/^MIT License/);
  });
});

describe('packaging: plugin manifests', () => {
  it('plugin.json points at the bundled mcp.json', () => {
    expect(plugin.mcpServers).toBe('./.claude-plugin/mcp.json');
    expect(plugin.license).toBe(pkg.license);
  });

  it('marketplace lists the plugin by name', () => {
    expect(marketplace.plugins).toHaveLength(1);
    expect(marketplace.plugins[0].name).toBe(plugin.name);
  });

  it('versions move in lockstep across package.json, both manifests, the npx pin and server_info', () => {
    const servers = Object.values(mcp) as Array<{ args: string[] }>;
    expect(servers).toHaveLength(1);
    const pins = servers[0]!.args.filter((a) => a.startsWith(`${pkg.name}@`));
    expect(pins).toEqual([`${pkg.name}@${pkg.version}`]);
    expect(plugin.version).toBe(pkg.version);
    expect(marketplace.plugins[0].version).toBe(pkg.version);
    expect(SERVER_VERSION).toBe(pkg.version);
  });
});

// npm's pack work is ~0.1 s; the rest is spawning the npm CLI, which on a loaded Windows host (AV
// scanning, many concurrent node processes) measured 5-7 s idle and exceeded 30 s under a full
// parallel suite. The spawn is synchronous, so vitest cannot interrupt it: the child timeout is what
// turns a real hang into a failure, and the test budget sits above it.
const PACK_TIMEOUT_MS = 150_000;

describe('packaging: npm pack file list', () => {
  it('ships only dist/ plus README, LICENSE and package.json', { timeout: PACK_TIMEOUT_MS + 30_000 }, () => {
    // --ignore-scripts is mandatory: `prepack` would rebuild, and `prebuild` empties dist/ while
    // other test files run workers forked from it.
    const out = runNpm(['pack', '--dry-run', '--json', '--ignore-scripts'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: PACK_TIMEOUT_MS,
    });
    const paths: string[] = JSON.parse(out)[0].files.map((f: { path: string }) => f.path.replace(/\\/g, '/'));
    const unexpected = paths.filter((p) => !p.startsWith('dist/') && !['README.md', 'LICENSE', 'package.json'].includes(p));
    expect(unexpected).toEqual([]);
    expect(paths).toEqual(expect.arrayContaining(['dist/host/cli.js', 'dist/worker/entry.js', 'LICENSE', 'package.json']));
  });
});

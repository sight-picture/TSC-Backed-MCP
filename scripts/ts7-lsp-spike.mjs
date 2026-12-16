#!/usr/bin/env node
// THROWAWAY SPIKE (row ts7-lsp-backend-spike). Not imported by src/, not a package.json script, not
// shipped. It answers one question: can a TypeScript 7 workspace's own `tsc --lsp --stdio`
// (typescript-go) stand in for the JS LanguageService this server drives today? It
//   1. launches the TS 7 language server over stdio with a hand-rolled Content-Length framer,
//   2. runs a fixed probe set (references, rename, implementation, call hierarchy, workspace symbol,
//      pull diagnostics) against --workspace,
//   3. runs the SAME positions through this server (dist/host/cli.js, needs `npm run build`) over MCP,
//   4. normalizes both sides to {file,line,col} and prints a per-tool missing/extra diff,
//   5. samples each side's process memory.
// Findings live in ai_docs/design/2026-09-24-ts7-lsp-spike.md.
//
// Usage: node scripts/ts7-lsp-spike.mjs [--tsc <abs TS 7 bin/tsc>] [--workspace <abs dir>]
//          [--tsconfig <name, default tsconfig.json>] [--via-shim] [--no-backend] [--trace] [--json <abs out file>]
// --trace prints every LSP message head (160 chars) to stderr.
// --via-shim spawns `node <tsc> --lsp --stdio` (the npm launcher) instead of the native exe the
// launcher resolves. On Windows the launcher is an extra node process that blocks in execFileSync
// with inherited stdio (on POSIX it execve()s into the exe). Memory is then sampled on the launcher,
// not tsc.exe, so the default spawns the exe directly.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// ---------------------------------------------------------------------------------------------
// Args

function parseArgs(argv) {
  const out = {
    tsc: join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc'),
    workspace: join(repoRoot, 'test', 'matrix', 'ts-6.0.3'),
    tsconfig: 'tsconfig.json',
    viaShim: false,
    backend: true,
    trace: false,
    json: undefined,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    const val = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === '--tsc') out.tsc = resolve(val());
    else if (a === '--workspace') out.workspace = resolve(val());
    else if (a === '--tsconfig') out.tsconfig = val();
    else if (a === '--via-shim') out.viaShim = true;
    else if (a === '--no-backend') out.backend = false;
    else if (a === '--trace') out.trace = true;
    else if (a === '--json') out.json = resolve(val());
    else if (a === '--make-utf16-fixture') out.makeUtf16 = resolve(val());
    else throw new Error(`unknown argument ${a}`);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Probe sets. Keyed by a file that identifies the fixture; a probe whose file is absent is skipped.

const PROBE_SETS = [
  {
    name: 'flat',
    marker: 'src/index.ts',
    probes: [
      { file: 'src/index.ts', line: 1, text: 'greet' },
      { file: 'src/index.ts', line: 4, text: 'greeting' },
    ],
    symbols: ['greet', 'greeting'],
    diagnostics: ['src/index.ts'],
  },
  {
    name: 'oop',
    marker: 'src/shapes.ts',
    probes: [
      { file: 'src/shapes.ts', line: 1, text: 'Shape' },
      { file: 'src/shapes.ts', line: 11, text: 'greet' },
      { file: 'src/shapes.ts', line: 25, text: 'run' },
      { file: 'src/hier.ts', line: 1, text: 'A' },
      { file: 'src/use.ts', line: 3, text: 'use' },
    ],
    symbols: ['Base', 'greet', 'Multi'],
    diagnostics: ['src/bad.ts', 'src/use.ts', 'src/view.tsx'],
  },
  {
    name: 'solution',
    marker: 'src/aliased.ts',
    probes: [
      { file: 'src/app.ts', line: 1, text: 'appName' },
      { file: 'src/aliased.ts', line: 2, text: 'aliased' },
    ],
    symbols: ['appName'],
    diagnostics: ['src/app.ts', 'src/aliased.ts', 'vite.config.ts'],
  },
  {
    // written by --make-utf16-fixture: astral characters BEFORE the probed identifier, so a
    // byte- or code-point-based column would differ from the UTF-16 one
    name: 'utf16',
    marker: 'src/utf16.ts',
    probes: [
      { file: 'src/utf16.ts', line: 1, text: 'after' },
      { file: 'src/utf16.ts', line: 2, text: 'f' },
    ],
    symbols: ['after'],
    diagnostics: ['src/utf16.ts'],
  },
  {
    name: 'repo-root',
    marker: 'src/core/position.ts',
    probes: [
      { file: 'src/core/position.ts', line: 13, text: 'LineIndex' },
      { file: 'src/core/position.ts', line: 182, text: 'resolveToken' },
    ],
    symbols: ['LineIndex', 'resolveToken'],
    diagnostics: ['src/core/position.ts'],
  },
];

// ---------------------------------------------------------------------------------------------
// Positions. The server addresses file:line + identifier text; LSP addresses 0-based line +
// UTF-16 character. JS strings are UTF-16, so a whole-token indexOf on the line IS the LSP
// character under positionEncoding utf-16 (src/core/position.ts is 1-based, same code units).

const ID = /[A-Za-z0-9_$\u0080-\uffff]/;

// Lines exactly as src/core/position.ts LineIndex numbers them: break on `\n` only, dropping a `\r`
// that precedes it. LineIndex deliberately does NOT break on a lone `\r` or U+2028/U+2029 (its doc
// comment), and the backend's `line` is LineIndex's, so splitting on those here would misalign
// every later line against it. (LSP itself also breaks on a lone `\r`: see the design doc.)
function lineTexts(text) {
  return text.split('\n').map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l));
}

// 1-based UTF-16 column of `token` as a whole token on `file`:`line`, or null when the file is not
// in `texts` or the token is not on that line (the diff key then shows `?`, never a guess).
function colOf(texts, lineCache, file, line, token) {
  if (typeof token !== 'string' || token === '' || !texts.has(file)) return null;
  let lines = lineCache.get(file);
  if (!lines) lineCache.set(file, (lines = lineTexts(texts.get(file))));
  const c = tokenColumn(lines[line - 1] ?? '', token);
  return c < 0 ? null : c + 1;
}

function tokenColumn(lineText, text) {
  let from = 0;
  for (;;) {
    const i = lineText.indexOf(text, from);
    if (i < 0) return -1;
    const before = i > 0 ? lineText[i - 1] : '';
    const after = lineText[i + text.length] ?? '';
    if (!ID.test(before) && !ID.test(after)) return i;
    from = i + 1;
  }
}

function uriOf(abs) {
  return pathToFileURL(abs).href;
}

function relFromUri(root, uri) {
  const p = fileURLToPath(uri);
  const r = relative(root, p).replace(/\\/g, '/');
  return r.startsWith('..') ? `<external>/${p.replace(/\\/g, '/').split('/').slice(-2).join('/')}` : r;
}

// ---------------------------------------------------------------------------------------------
// Minimal LSP client: Content-Length framing over the child's stdio.

class LspClient {
  #child;
  #buf = Buffer.alloc(0);
  #next = 1;
  #pending = new Map();
  notifications = [];
  serverRequests = [];
  stderr = '';
  exited = null;

  #trace;

  constructor(child, trace = false) {
    this.#child = child;
    this.#trace = trace;
    child.stdout.on('data', (d) => this.#onData(d));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => {
      if (this.stderr.length < 8000) this.stderr += d;
    });
    child.on('exit', (code, signal) => {
      this.exited = { code, signal };
      for (const { reject, method } of this.#pending.values()) reject(new Error(`server exited during ${method}`));
      this.#pending.clear();
    });
  }

  #send(msg) {
    if (this.#trace) process.stderr.write(`--> ${JSON.stringify(msg).slice(0, 160)}\n`);
    const body = Buffer.from(JSON.stringify(msg), 'utf8');
    this.#child.stdin.write(`Content-Length: ${body.length}\r\n\r\n`);
    this.#child.stdin.write(body);
  }

  #onData(d) {
    this.#buf = Buffer.concat([this.#buf, d]);
    for (;;) {
      const sep = this.#buf.indexOf('\r\n\r\n');
      if (sep < 0) return;
      const header = this.#buf.subarray(0, sep).toString('ascii');
      const m = /Content-Length:\s*(\d+)/i.exec(header);
      if (!m) throw new Error(`bad LSP header: ${header}`);
      const len = Number(m[1]);
      if (this.#buf.length < sep + 4 + len) return;
      const body = this.#buf.subarray(sep + 4, sep + 4 + len).toString('utf8');
      this.#buf = this.#buf.subarray(sep + 4 + len);
      this.#dispatch(JSON.parse(body));
    }
  }

  #dispatch(msg) {
    if (this.#trace) process.stderr.write(`<-- ${JSON.stringify(msg).slice(0, 160)}\n`);
    if (msg.id !== undefined && msg.method === undefined) {
      const p = this.#pending.get(msg.id);
      if (!p) return;
      this.#pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(Object.assign(new Error(`${p.method}: ${msg.error.message}`), { lspError: msg.error }));
      else p.resolve(msg.result);
      return;
    }
    if (msg.id !== undefined) {
      // server -> client request: answer minimally so the server never blocks on us
      this.serverRequests.push(msg.method);
      let result = null;
      if (msg.method === 'workspace/configuration') result = (msg.params?.items ?? []).map(() => null);
      this.#send({ jsonrpc: '2.0', id: msg.id, result });
      return;
    }
    this.notifications.push(msg);
  }

  request(method, params, timeoutMs = 60_000) {
    const id = this.#next++;
    return new Promise((resolvePromise, reject) => {
      if (this.exited) return reject(new Error(`server already exited before ${method}`));
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error(`${method} timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      this.#pending.set(id, { resolve: resolvePromise, reject, method, timer });
      // typescript-go rejects `params: null` on shutdown ("expected no params"): omit it entirely
      this.#send({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) });
    });
  }

  notify(method, params) {
    this.#send({ jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }) });
  }
}

// ---------------------------------------------------------------------------------------------
// Process memory: working set (Windows) / RSS (POSIX) of a pid, in MB.

function memoryMb(pid) {
  try {
    if (process.platform === 'win32') {
      const out = execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8' });
      const m = /"([\d.,\s]+) K"/.exec(out);
      return m ? Math.round(Number(m[1].replace(/[^\d]/g, '')) / 1024) : null;
    }
    const out = execFileSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' });
    return Math.round(Number(out.trim()) / 1024);
  } catch {
    return null;
  }
}

// Direct children of `pid`, or null when they could not be enumerated: null is NOT "none", so the
// leftover check reports it as unknown instead of passing.
export function childPids(pid) {
  try {
    if (process.platform === 'win32') {
      const out = execFileSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter "ParentProcessId=${pid}").ProcessId`],
        { encoding: 'utf8' },
      );
      return out.split(/\s+/).filter(Boolean).map(Number);
    }
    const out = execFileSync('ps', ['-e', '-o', 'pid=,ppid='], { encoding: 'utf8' });
    const children = [];
    for (const row of out.split(/\r?\n/)) {
      if (!row.trim()) continue;
      const fields = row.trim().split(/\s+/);
      if (fields.length !== 2 || !fields.every((field) => /^\d+$/.test(field))) return null;
      const [child, parent] = fields.map(Number);
      if (!Number.isSafeInteger(child) || child <= 0 || !Number.isSafeInteger(parent) || parent < 0) return null;
      if (parent === pid) children.push(child);
    }
    return children;
  } catch {
    return null;
  }
}

// Alive pids among `known` plus the current children of `parent`; null when the children could
// not be enumerated (the caller reports "unknown").
export function leftovers(known, parent) {
  const kids = childPids(parent);
  return kids === null ? null : [...new Set([...known, ...kids])].filter(alive);
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------------------------
// LSP side

async function resolveNativeExe(tscPath) {
  const getExe = join(dirname(tscPath), '..', 'lib', 'getExePath.js');
  if (!existsSync(getExe)) throw new Error(`${getExe} not found: is ${tscPath} a TypeScript 7 bin/tsc?`);
  const mod = await import(pathToFileURL(getExe).href);
  return mod.default();
}

function listSourceFiles(root, limit = 400) {
  const out = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (out.length >= limit) return;
      if (e.name === 'node_modules' || e.name.startsWith('.') || e.name === 'dist') continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|tsx|mts|cts)$/.test(e.name) && !e.name.endsWith('.d.ts')) out.push(p);
    }
  };
  walk(root);
  return out;
}

function normLocations(root, locs) {
  return (locs ?? []).map((l) => {
    const uri = l.uri ?? l.targetUri;
    const range = l.range ?? l.targetSelectionRange ?? l.targetRange;
    return { file: relFromUri(root, uri), line: range.start.line + 1, col: range.start.character + 1 };
  });
}

function normWorkspaceEdit(root, edit) {
  const hits = [];
  if (!edit) return hits;
  for (const [uri, edits] of Object.entries(edit.changes ?? {})) {
    for (const e of edits) hits.push({ file: relFromUri(root, uri), line: e.range.start.line + 1, col: e.range.start.character + 1, newText: e.newText });
  }
  for (const dc of edit.documentChanges ?? []) {
    if (!dc.textDocument) {
      hits.push({ file: `<resource op ${dc.kind}>`, line: 0, col: 0 });
      continue;
    }
    for (const e of dc.edits) hits.push({ file: relFromUri(root, dc.textDocument.uri), line: e.range.start.line + 1, col: e.range.start.character + 1, newText: e.newText });
  }
  return hits;
}

async function runLsp(opts, set, texts) {
  const root = opts.workspace;
  const lineCache = new Map();
  let command;
  let args;
  if (opts.viaShim) {
    command = process.execPath;
    args = [opts.tsc, '--lsp', '--stdio'];
  } else {
    command = await resolveNativeExe(opts.tsc);
    args = ['--lsp', '--stdio'];
  }
  const report = { command: [command, ...args].join(' '), tools: {}, errors: [] };
  const child = spawn(command, args, { cwd: root, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const pids = new Set([child.pid]);
  const killAll = () => {
    for (const pid of [...pids, ...(childPids(child.pid) ?? [])]) if (alive(pid)) try { process.kill(pid); } catch { /* gone */ }
  };
  process.on('exit', killAll);
  const lsp = new LspClient(child, opts.trace);
  try {
    const t0 = Date.now();
    const init = await lsp.request('initialize', {
      processId: process.pid,
      clientInfo: { name: 'ts7-lsp-spike' },
      rootUri: uriOf(root),
      workspaceFolders: [{ uri: uriOf(root), name: 'ws' }],
      capabilities: {
        general: { positionEncodings: ['utf-16'] },
        workspace: { workspaceFolders: true, configuration: true, symbol: {} },
        textDocument: {
          synchronization: {},
          references: {},
          rename: { prepareSupport: true },
          implementation: { linkSupport: false },
          callHierarchy: {},
          diagnostic: {},
          publishDiagnostics: {},
        },
        window: { workDoneProgress: false },
      },
    });
    report.serverInfo = init.serverInfo;
    report.positionEncoding = init.capabilities.positionEncoding ?? '(not stated: LSP default utf-16)';
    report.capabilities = Object.keys(init.capabilities).sort();
    report.typeHierarchyProvider = 'typeHierarchyProvider' in init.capabilities;
    report.capabilityDetail = Object.fromEntries(
      ['diagnosticProvider', 'renameProvider', 'workspace', 'textDocumentSync', 'experimental'].map((k) => [k, init.capabilities[k]]),
    );
    report.initializeMs = Date.now() - t0;
    lsp.notify('initialized', {});

    // Open ONLY the probe/diagnostic files: cross-file answers must come from the server's own
    // project loading, as they would for an agent that never opens the rest.
    const openFiles = [...new Set([...set.probes.map((p) => p.file), ...set.diagnostics])].filter((f) => texts.has(f));
    for (const f of openFiles) {
      lsp.notify('textDocument/didOpen', {
        textDocument: { uri: uriOf(join(root, f)), languageId: f.endsWith('x') ? 'typescriptreact' : 'typescript', version: 1, text: texts.get(f) },
      });
    }
    report.opened = openFiles;
    const tLoad = Date.now();
    // the first request forces project load; time it separately
    await lsp.request('workspace/symbol', { query: set.symbols[0] ?? 'x' }).catch((e) => report.errors.push(String(e.message)));
    report.firstRequestMs = Date.now() - tLoad;
    report.memoryAfterLoadMb = memoryMb(child.pid);

    const call = async (tool, key, fn) => {
      report.tools[tool] ??= {};
      try {
        report.tools[tool][key] = await fn();
      } catch (e) {
        report.tools[tool][key] = { error: e.lspError ? `${e.lspError.code} ${e.lspError.message}` : String(e.message) };
      }
    };

    for (const p of set.probes) {
      const key = `${p.file}:${p.line}:${p.text}`;
      const lineText = lineTexts(texts.get(p.file) ?? '')[p.line - 1] ?? '';
      const col = tokenColumn(lineText, p.text);
      if (col < 0) {
        report.errors.push(`probe ${key}: token not found on line`);
        continue;
      }
      const td = { uri: uriOf(join(root, p.file)) };
      const position = { line: p.line - 1, character: col };
      await call('references', key, async () =>
        normLocations(root, await lsp.request('textDocument/references', { textDocument: td, position, context: { includeDeclaration: true } })),
      );
      // UTF-16 check: the reference AT the probe must come back at the column the whole-token
      // indexOf computed (1-based), i.e. the server counts the same code units the backend does.
      const self = Array.isArray(report.tools.references[key]) ? report.tools.references[key].find((h) => h.file === p.file && h.line === p.line && h.col === col + 1) : undefined;
      (report.positionCheck ??= {})[key] = { expectedCol: col + 1, matched: self !== undefined };
      await call('rename', key, async () => normWorkspaceEdit(root, await lsp.request('textDocument/rename', { textDocument: td, position, newName: `${p.text}Renamed` })));
      await call('implementation', key, async () => {
        const r = await lsp.request('textDocument/implementation', { textDocument: td, position });
        return normLocations(root, r === null ? [] : Array.isArray(r) ? r : [r]);
      });
      await call('callers', key, async () => {
        const items = (await lsp.request('textDocument/prepareCallHierarchy', { textDocument: td, position })) ?? [];
        const hits = [];
        for (const item of items) {
          const incoming = (await lsp.request('callHierarchy/incomingCalls', { item })) ?? [];
          // The backend reports the CALLING declaration (a module-level call reports the file at
          // line 1), so compare on `from.selectionRange`; keep the call-site ranges alongside.
          for (const c of incoming) {
            hits.push({
              file: relFromUri(root, c.from.uri),
              line: c.from.selectionRange.start.line + 1,
              col: c.from.selectionRange.start.character + 1,
              from: `${c.from.name} (kind ${c.from.kind})`,
              callSites: c.fromRanges.map((r) => `${r.start.line + 1}:${r.start.character + 1}`),
            });
          }
        }
        return hits;
      });
    }
    for (const q of set.symbols) {
      await call('symbols', q, async () => {
        const r = (await lsp.request('workspace/symbol', { query: q })) ?? [];
        return r
          .filter((s) => s.location?.uri && !/node_modules|\/lib\.|bundled:/.test(s.location.uri))
          .map((s) => {
            const file = relFromUri(root, s.location.uri);
            const line = (s.location.range?.start.line ?? -1) + 1;
            // location.range is the whole declaration (it starts at `export`); the backend reports no
            // column at all. Both sides therefore take the column of the NAME token on the line.
            return { file, line, col: colOf(texts, lineCache, file, line, s.name), name: s.name };
          });
      });
    }
    for (const f of set.diagnostics.filter((d) => texts.has(d))) {
      await call('diagnostics', f, async () => {
        const r = await lsp.request('textDocument/diagnostic', { textDocument: { uri: uriOf(join(root, f)) } });
        return (r.items ?? []).map((d) => ({ file: f, line: d.range.start.line + 1, col: d.range.start.character + 1, code: d.code, message: d.message.split('\n')[0] }));
      });
    }
    report.memoryAfterProbesMb = memoryMb(child.pid);
    report.serverRequests = [...new Set(lsp.serverRequests)];
    report.notificationMethods = [...new Set(lsp.notifications.map((n) => n.method))];
    // typescript-go logs each project it builds as "Project '<tsconfig>'\n\tFiles (<n>)": the only
    // view of WHICH tsconfigs it loaded for the opened files (there is no LSP request for it).
    const projects = new Map();
    for (const n of lsp.notifications) {
      if (n.method !== 'window/logMessage') continue;
      for (const m of String(n.params?.message ?? '').matchAll(/Project '([^']+)'\s*\n\s*Files \((\d+)\)/g)) projects.set(m[1], Number(m[2]));
    }
    report.projectsLoaded = Object.fromEntries(projects);

    await lsp.request('shutdown', undefined, 10_000).catch((e) => report.errors.push(`shutdown: ${e.message}`));
    lsp.notify('exit');
    await waitExit(child, 5000);
  } catch (e) {
    report.errors.push(String(e?.stack ?? e));
  } finally {
    if (lsp.exited === null) killAll();
    report.exit = lsp.exited ?? '(killed)';
    report.stderrTail = lsp.stderr.slice(-1500);
    report.leftoverPids = leftovers(pids, child.pid);
    process.off('exit', killAll);
  }
  return report;
}

function waitExit(child, ms) {
  return new Promise((res) => {
    if (child.exitCode !== null || child.signalCode !== null) return res();
    const t = setTimeout(res, ms);
    child.once('exit', () => {
      clearTimeout(t);
      res();
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Backend side: this server over MCP stdio.

function parseToolResult(r) {
  const text = r.content?.find((c) => c.type === 'text')?.text;
  if (r.isError) return { error: text ?? 'isError' };
  if (r.structuredContent) return r.structuredContent;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

// The usage envelope groups hits by file; walk any result and pull every {file?, line, ...} hit,
// inheriting the enclosing file key. Shapes differ per tool, so this is deliberately structural.
function collectHits(node, file, out = []) {
  if (Array.isArray(node)) {
    for (const n of node) collectHits(n, file, out);
    return out;
  }
  if (node === null || typeof node !== 'object') return out;
  const f = typeof node.file === 'string' ? node.file : file;
  if (typeof node.line === 'number' && f !== undefined) {
    const hit = { file: f, line: node.line };
    for (const k of ['character', 'text', 'name', 'kind']) if (node[k] !== undefined) hit[k] = node[k];
    out.push(hit);
  }
  for (const [k, v] of Object.entries(node)) {
    if (k === 'at' || k === 'declaredAt') continue;
    if (v && typeof v === 'object' && !Array.isArray(v) && /\.(ts|tsx|mts|cts|d\.ts)$/.test(k)) collectHits(v, k, out);
    else if (Array.isArray(v) && /\.(ts|tsx|mts|cts)$/.test(k)) collectHits(v.map((x) => (typeof x === 'object' ? { ...x, file: k } : x)), k, out);
    else if (typeof v === 'object') collectHits(v, f, out);
  }
  return out;
}

// Give every backend hit the LSP side's 1-based UTF-16 `col`, from what the hit carries:
//   `character` (diagnostics; already 1-based UTF-16, src/core/position.ts) is used as-is;
//   `kind: 'module'` (a module-level caller, text '') is the file itself: col 1, which is what the
//     LSP's File-kind `from.selectionRange` (0:0) normalizes to;
//   otherwise the whole-token column of `text` (usage hits) or `name` (symbol_search) on the line,
//     the same tokenColumn the LSP probe positions use. Not found -> null, shown as `?` in the key.
function withCols(hits, texts, lineCache) {
  return hits.map((h) => {
    let col;
    if (typeof h.character === 'number') col = h.character;
    else if (h.kind === 'module') col = 1;
    else col = colOf(texts, lineCache, h.file, h.line, h.text ?? h.name);
    return { ...h, col };
  });
}

async function runBackend(opts, set, texts) {
  const lineCache = new Map();
  const hits = (r) => withCols(collectHits(r), texts, lineCache);
  const cli = join(repoRoot, 'dist', 'host', 'cli.js');
  if (!existsSync(cli)) throw new Error(`${cli} missing: run npm run build first`);
  const report = { tools: {}, raw: {}, errors: [] };
  const transport = new StdioClientTransport({ command: process.execPath, args: [cli], stderr: 'pipe' });
  const client = new Client({ name: 'ts7-lsp-spike', version: '0.0.0' });
  let serverPid;
  try {
    await client.connect(transport);
    serverPid = transport.pid;
    const call = async (name, args) => parseToolResult(await client.callTool({ name, arguments: args }));
    const load = await call('workspace_load', { path: join(opts.workspace, opts.tsconfig) });
    report.load = load;
    if (load.error) return report;
    const workspaceId = load.workspaceId;
    const status = await call('workspace_status', { workspaceId });
    report.typescript = status.typescript ?? status.ts ?? status;
    const record = async (tool, key, name, args, pick) => {
      report.tools[tool] ??= {};
      report.raw[tool] ??= {};
      const r = await call(name, { workspaceId, ...args });
      report.raw[tool][key] = r;
      report.tools[tool][key] = r.error ? { error: r.error } : pick(r);
    };
    for (const p of set.probes) {
      const key = `${p.file}:${p.line}:${p.text}`;
      const pos = { file: p.file, line: p.line, text: p.text };
      await record('references', key, 'find_references', { ...pos, cap: 1000 }, hits);
      await record('rename', key, 'rename_preview', { ...pos, newName: `${p.text}Renamed`, cap: 1000, diffLimit: 0 }, (r) => r.files ?? r);
      await record('implementation', key, 'find_implementations', { ...pos, cap: 1000 }, hits);
      await record('callers', key, 'callers_callees', { ...pos, direction: 'callers', cap: 1000 }, hits);
    }
    for (const q of set.symbols) await record('symbols', q, 'symbol_search', { query: q, cap: 1000 }, hits);
    const diagFiles = set.diagnostics.filter((d) => existsSync(join(opts.workspace, d)));
    if (diagFiles.length) await record('diagnostics', 'files', 'project_diagnostics', { files: diagFiles, cap: 1000 }, hits);
    // the backend's memory: the per-workspace worker is a child of the server process
    report.workerPids = serverPid ? childPids(serverPid) : [];
    report.workerMemoryMb = report.workerPids === null ? 'unknown (child enumeration failed)' : report.workerPids.map((pid) => memoryMb(pid));
    await call('workspace_close', { workspaceId });
  } catch (e) {
    report.errors.push(String(e?.stack ?? e));
  } finally {
    await client.close().catch(() => {});
    // the server and the workers seen above (a worker is orphaned, not reparented, if the server dies)
    report.leftoverPids = serverPid ? leftovers([serverPid, ...(report.workerPids ?? [])], serverPid) : [];
  }
  return report;
}

// ---------------------------------------------------------------------------------------------
// Diff

// file:line:col, col 1-based UTF-16; `?` = no column could be derived (never silently matched).
const hitKey = (h) => `${h.file}:${h.line}:${h.col ?? '?'}`;

function countKeys(hits) {
  const m = new Map();
  for (const h of hits) m.set(hitKey(h), (m.get(hitKey(h)) ?? 0) + 1);
  return m;
}

// Multiset diff: a key reported twice on one side and once on the other shows up once in the
// surplus side's list, so same-position duplicates are compared, not collapsed.
function diffHits(lspHits, backendHits) {
  if (!Array.isArray(lspHits) || !Array.isArray(backendHits)) return { note: 'error on one side', lsp: lspHits, backend: backendHits };
  const a = countKeys(lspHits);
  const b = countKeys(backendHits);
  const surplus = (x, y) => [...x].flatMap(([k, n]) => Array(Math.max(0, n - (y.get(k) ?? 0))).fill(k));
  return { lsp: lspHits.length, backend: backendHits.length, onlyLsp: surplus(a, b), onlyBackend: surplus(b, a) };
}

function diffRename(lspHits, backendFiles) {
  if (!Array.isArray(lspHits) || !Array.isArray(backendFiles)) return { note: 'error on one side', lsp: lspHits, backend: backendFiles };
  const a = {};
  for (const h of lspHits) a[h.file] = (a[h.file] ?? 0) + 1;
  const b = {};
  for (const f of backendFiles) b[String(f.fileName).replace(/\\/g, '/')] = f.changes;
  const files = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  const mismatch = files.filter((f) => a[f] !== b[f]).map((f) => `${f}: lsp ${a[f] ?? 0} / backend ${b[f] ?? 0}`);
  return { lspEdits: lspHits.length, backendEdits: Object.values(b).reduce((s, n) => s + n, 0), mismatch };
}

export function compare(lspReport, backendReport) {
  const out = {};
  for (const tool of ['references', 'rename', 'implementation', 'callers', 'symbols']) {
    const l = lspReport.tools[tool] ?? {};
    const b = backendReport?.tools[tool] ?? {};
    out[tool] = {};
    for (const key of Object.keys(l)) out[tool][key] = tool === 'rename' ? diffRename(l[key], b[key]) : diffHits(l[key], b[key]);
  }
  const byFile = lspReport.tools.diagnostics ?? {};
  const results = Object.values(byFile);
  const lDiag = results.every(Array.isArray) ? results.flat() : byFile;
  const bDiag = backendReport?.tools.diagnostics?.files;
  out.diagnostics = { all: diffHits(lDiag, bDiag) };
  return out;
}

// ---------------------------------------------------------------------------------------------

async function main() {
  const opts = parseArgs(process.argv);
  if (opts.makeUtf16) {
    // Point this at a scratch directory, never at a tracked tree. Then run with --workspace <it>
    // --no-backend (it has no typescript of its own for the backend to resolve).
    mkdirSync(join(opts.makeUtf16, 'src'), { recursive: true });
    writeFileSync(
      join(opts.makeUtf16, 'tsconfig.json'),
      JSON.stringify({ compilerOptions: { strict: true, target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', noEmit: true }, include: ['src'] }, null, 2),
    );
    writeFileSync(
      join(opts.makeUtf16, 'src', 'utf16.ts'),
      "export const s = '\u{1F600}\u{1F600}'; export const after = s;\nexport function f(): string { return after + f.name; }\n",
    );
    console.log(`utf16 fixture written to ${opts.makeUtf16}`);
    return;
  }
  if (!existsSync(opts.workspace) || !statSync(opts.workspace).isDirectory()) throw new Error(`--workspace ${opts.workspace} is not a directory`);
  if (!existsSync(opts.tsc)) throw new Error(`--tsc ${opts.tsc} not found`);
  const set = PROBE_SETS.find((s) => existsSync(join(opts.workspace, s.marker)));
  if (!set) throw new Error(`no probe set matches ${opts.workspace} (markers: ${PROBE_SETS.map((s) => s.marker).join(', ')})`);
  const texts = new Map();
  for (const f of listSourceFiles(opts.workspace)) texts.set(relative(opts.workspace, f).replace(/\\/g, '/'), readFileSync(f, 'utf8'));

  console.log(`probe set: ${set.name}  workspace: ${opts.workspace}`);
  const lsp = await runLsp(opts, set, texts);
  console.log(`\n== LSP: ${lsp.serverInfo?.name ?? '?'} ${lsp.serverInfo?.version ?? ''}  (${lsp.command})`);
  console.log(`positionEncoding: ${lsp.positionEncoding}  typeHierarchyProvider: ${lsp.typeHierarchyProvider}`);
  console.log(`capabilities: ${lsp.capabilities?.join(', ')}`);
  console.log(`capability detail: ${JSON.stringify(lsp.capabilityDetail)}`);
  console.log(`initialize ${lsp.initializeMs} ms, first request ${lsp.firstRequestMs} ms; memory after load ${lsp.memoryAfterLoadMb} MB, after probes ${lsp.memoryAfterProbesMb} MB`);
  console.log(`server->client requests: ${lsp.serverRequests?.join(', ') || 'none'}; notifications: ${lsp.notificationMethods?.join(', ') || 'none'}`);
  console.log(`projects loaded (last logged file count): ${JSON.stringify(lsp.projectsLoaded)}`);
  console.log(`UTF-16 column check (probe's own reference at the indexOf column): ${JSON.stringify(lsp.positionCheck)}`);
  console.log(`exit: ${JSON.stringify(lsp.exit)}; leftover pids: ${lsp.leftoverPids === null ? 'unknown' : JSON.stringify(lsp.leftoverPids)}`);
  if (lsp.errors.length) console.log(`errors: ${lsp.errors.join(' | ')}`);

  let backend;
  if (opts.backend) {
    backend = await runBackend(opts, set, texts);
    console.log(`\n== backend: ${backend.load?.error ? `LOAD REFUSED: ${backend.load.error}` : JSON.stringify(backend.typescript)}`);
    console.log(`worker memory MB: ${JSON.stringify(backend.workerMemoryMb)}; leftover pids: ${backend.leftoverPids === null ? 'unknown' : JSON.stringify(backend.leftoverPids)}`);
    if (backend.errors.length) console.log(`errors: ${backend.errors.join(' | ')}`);
  }

  const diff = compare(lsp, backend);
  console.log('\n== per-tool diff (file:line:col multiset; rename = edits per file; onlyLsp = LSP reported, backend did not)');
  for (const [tool, byKey] of Object.entries(diff)) {
    for (const [key, d] of Object.entries(byKey)) {
      const ok = d.mismatch ? d.mismatch.length === 0 : d.onlyLsp?.length === 0 && d.onlyBackend?.length === 0;
      console.log(`${ok ? 'SAME' : 'DIFF'}  ${tool.padEnd(14)} ${key.padEnd(34)} ${JSON.stringify(d)}`);
    }
  }
  if (opts.json) {
    writeFileSync(opts.json, JSON.stringify({ opts, set: set.name, lsp, backend, diff }, null, 2));
    console.log(`\nfull report: ${opts.json}`);
  }
  const sides = [['LSP', lsp.leftoverPids], ...(backend ? [['backend', backend.leftoverPids]] : [])];
  for (const [side, pids] of sides) {
    if (pids === null) console.log(`WARNING: ${side} leftover processes unknown (child enumeration failed)`);
    else if (pids.length) console.log(`WARNING: ${side} leftover processes ${pids.join(', ')}`);
    else continue;
    process.exitCode = 2;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main().catch((e) => {
    console.error(e?.stack ?? e);
    process.exitCode = 1;
  });
}

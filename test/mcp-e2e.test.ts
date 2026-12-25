import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';
import { CallToolResultSchema, ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { createRefusedWorkspace, REFUSED_TS_VERSION } from './helpers/refused-workspace.js';
import { EXPECTED_TOOLS, WRITERS } from './helpers/tool-names.js';

// The REAL server, over the REAL stdio protocol: `node dist/host/cli.js` driven by the MCP SDK
// client. Everything else in the suite calls modules directly; this is the only test that proves
// the process a client would actually launch works end to end.
const CLI = resolve('dist/host/cli.js');

let client: Client | undefined;
let root: string;
const clients: Client[] = [];
const serverPids = new WeakMap<Client, number>();

async function connect(env: Record<string, string> = {}): Promise<Client> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [CLI],
    env: { ...getDefaultEnvironment(), ...env },
    stderr: 'pipe',
  });
  const c = new Client({ name: 'e2e', version: '0.0.0' });
  await c.connect(transport);
  serverPids.set(c, transport.pid!);
  clients.push(c);
  return c;
}

type Result = { isError?: boolean; content: { type: string; text: string }[] };
async function call(c: Client, name: string, args: Record<string, unknown> = {}): Promise<{ isError: boolean; text: string; json: any }> {
  const r = (await c.callTool({ name, arguments: args })) as Result;
  const text = r.content.map((x) => x.text).join('');
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { isError: r.isError === true, text, json };
}

beforeEach(() => {
  root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-e2e-'));
  cpSync(resolve('test/fixtures/flat'), root, { recursive: true });
});
afterEach(async () => {
  for (const c of clients.splice(0)) await c.close().catch(() => undefined);
  client = undefined;
  rmSync(root, { recursive: true, force: true });
});

describe('MCP server over stdio', () => {
  it.each([false, true])('pure stdin EOF exits host and workers within five seconds (loaded=%s)', async (loaded) => {
    const child = spawn(process.execPath, [CLI], { stdio: ['pipe', 'pipe', 'pipe'] });
    const exited = new Promise<void>((resolve) => child.once('close', () => resolve()));
    const lines = createInterface({ input: child.stdout });
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (data: string) => { stderr += data; });
    let sequence = 0;
    // Everything before EOF shares one budget, so with the 5 s exit wait it stays under the 20 s test limit
    // and a slow step fails with its own message instead of the runner's.
    const setupDeadline = Date.now() + 14_000;
    const setupLeft = () => Math.max(1, setupDeadline - Date.now());
    const pending = new Map<number, (message: { result?: unknown; error?: unknown }) => void>();
    lines.on('line', (line) => {
      const message = JSON.parse(line) as { id?: number; result?: unknown; error?: unknown };
      if (message.id !== undefined) pending.get(message.id)?.(message);
    });
    const request = (method: string, params: unknown) => new Promise<unknown>((resolve, reject) => {
      const id = ++sequence;
      const timeout = setTimeout(() => {
        pending.delete(id);
        reject(new Error('Raw MCP request timed out: ' + method + '; ' + stderr));
      }, Math.min(10_000, setupLeft()));
      pending.set(id, (message) => {
        clearTimeout(timeout);
        pending.delete(id);
        if (message.error) reject(new Error(JSON.stringify(message.error)));
        else resolve(message.result);
      });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
    let workers: number[] = [];
    try {
      await request('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'eof', version: '1' } });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
      if (loaded) {
        const result = await request('tools/call', { name: 'workspace_load', arguments: { path: join(root, 'tsconfig.json') } }) as Result;
        expect(result.isError, JSON.stringify(result)).not.toBe(true);
        workers = await workerPids(child.pid!, setupLeft());
        expect(workers.length).toBeGreaterThan(0);
      }
      const deadline = Date.now() + 5_000;
      child.stdin.end();
      while ((child.exitCode === null || workers.some(pidAlive)) && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(child.exitCode, stderr).toBe(0);
      expect(workers.filter(pidAlive), 'workers surviving pure EOF').toEqual([]);
    } finally {
      // Only after the verdict: reap the exact children this test captured, never SDK close.
      for (const pid of workers) if (pidAlive(pid)) process.kill(pid);
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await exited;
      lines.close();
    }
  }, 20_000);

  it('lists the spine surface with correct read-only/destructive annotations', async () => {
    client = await connect();
    const { tools } = await client.listTools();
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(Object.keys(byName).sort()).toEqual(EXPECTED_TOOLS);
    for (const t of tools) {
      const writer = WRITERS.includes(t.name);
      expect(t.annotations?.readOnlyHint, t.name).toBe(!writer);
      expect(t.annotations?.destructiveHint, t.name).toBe(writer);
      expect(t.annotations?.openWorldHint, t.name).toBe(false);
      expect(t.description, t.name).toBeTruthy();
    }
    expect((byName.rename_apply!.inputSchema.required ?? []) as string[]).toEqual(expect.arrayContaining(['workspaceId', 'editId']));
    // The hand-built list keeps every field description and the declared bounds.
    const renameProps = byName.rename_apply!.inputSchema.properties as Record<string, { description?: string }>;
    expect(renameProps.workspaceId!.description).toBe('Required: mutating tools never guess the workspace.');
    const findRefs = byName.find_references!.inputSchema;
    expect(findRefs.required ?? []).toEqual(expect.arrayContaining(['file', 'line', 'text']));
    const findProps = findRefs.properties as Record<string, { description?: string; minimum?: number; maximum?: number }>;
    expect(findProps.workspaceId!.description).toBe('Omit only when exactly one workspace is loaded.');
    expect(findProps.line).toMatchObject({ type: 'integer', minimum: 1, description: '1-based line, as shown by Read/grep.' });
    expect(findProps.line!.maximum).toBeUndefined();
    expect(Object.keys(byName.rename_preview!.inputSchema.properties ?? {})).toEqual(expect.arrayContaining(['cap', 'diffLimit']));
  });

  it('instructions do not claim undo is memory-only (undo records persist via the undo store)', async () => {
    client = await connect();
    expect(client.getInstructions() ?? '').not.toMatch(/memory only|in memory/i);
  });

  it('answers server_info', async () => {
    client = await connect();
    const r = await call(client, 'server_info');
    expect(r.isError).toBe(false);
    expect(r.json).toMatchObject({ name: 'tsc-backed-mcp', protocol: 'stdio' });
  });

  it.each([
    ['absent params', undefined],
    ['empty params', {}],
    ['missing name', { arguments: {} }],
    ['numeric name', { name: 7 }],
    ['string arguments', { name: 'server_info', arguments: 'bad' }],
    ['array arguments', { name: 'server_info', arguments: [] }],
    ['null arguments', { name: 'server_info', arguments: null }],
    ['number arguments', { name: 'server_info', arguments: 7 }],
    ['boolean arguments', { name: 'server_info', arguments: false }],
    ['malformed task', { name: 'server_info', task: { ttl: 'bad' } }],
  ])('protocol errors: rejects %s and keeps serving', async (_label, params) => {
    client = await connect();
    const request = params === undefined ? { method: 'tools/call' } : { method: 'tools/call', params };
    await expect(client.request(request, CallToolResultSchema)).rejects.toMatchObject({
      code: ErrorCode.InvalidParams,
      message: 'MCP error -32602: MCP error -32602: Invalid tools/call parameters; expected name and optional object arguments.',
    });
    expect((await call(client, 'server_info')).isError).toBe(false);
  });

  it.each([
    ['ordinary', 'unknown_tool', '"unknown_tool"'],
    ['newline', 'unknown\ntool', '"unknown\\ntool"'],
    ['oversized', 'x'.repeat(1000), '"' + 'x'.repeat(80) + '… (1000 chars)"'],
  ])('protocol errors: rejects %s unknown name with bounded discovery guidance', async (_label, name, displayed) => {
    client = await connect();
    await expect(client.callTool({ name })).rejects.toMatchObject({
      code: ErrorCode.InvalidParams,
      message: 'MCP error -32602: MCP error -32602: Tool ' + displayed + ' not found; call tools/list for available tools.',
    });
    expect((await call(client, 'server_info')).isError).toBe(false);
  });

  it.each([
    { name: 'server_info' },
    { name: 'server_info', arguments: {} },
    { name: 'server_info', _meta: { custom: 'kept' } },
    { name: 'server_info', extra: 'stripped' },
  ])('protocol errors: preserves valid canonical parameters %j', async (params) => {
    client = await connect();
    const result = await client.request({ method: 'tools/call', params }, CallToolResultSchema);
    expect(result.isError).not.toBe(true);
    expect(result.content).toEqual([{ type: 'text', text: expect.stringContaining('"protocol":"stdio"') }]);
  });

  it('returns agent-facing instructions on initialize', async () => {
    client = await connect();
    const instructions = client.getInstructions();
    expect(typeof instructions).toBe('string');
    for (const point of ['workspace_load', 'ABSOLUTE', 'workspaceId', 'rename_preview', 'revert', 'ast-grep']) {
      expect(instructions, point).toContain(point);
    }
    // Paid once per session: keep it a few lines.
    expect(instructions!.length).toBeLessThan(800);
  });

  it('full workflow: load -> read tools -> preview -> apply -> revert, on real files', async () => {
    client = await connect();
    const tsconfig = join(root, 'tsconfig.json');
    const file = join(root, 'src/index.ts');
    const original = readFileSync(file);

    const load = await call(client, 'workspace_load', { path: tsconfig });
    expect(load.isError, load.text).toBe(false);
    expect(load.json.workspaceId).toBe('ws_1');
    expect(load.json.version).toMatch(/^5\.9\./);

    expect((await call(client, 'workspace_list')).json.workspaces).toHaveLength(1);
    const status = await call(client, 'workspace_status', {});
    expect(status.json.projects).toHaveLength(1);
    expect(status.json.resolvedFrom.replace(/\\/g, '/')).toContain('/typescript/');

    const syms = await call(client, 'document_symbols', { file });
    expect(syms.json.symbols.map((s: { name: string }) => s.name)).toContain('greet');

    const refs = await call(client, 'find_references', { file, line: 1, text: 'greet' });
    expect(refs.json.total).toBe(2);
    const capped = await call(client, 'find_references', { file, line: 1, text: 'greet', cap: 1 });
    expect(capped.json).toMatchObject({ truncated: true, total: 2, omitted: 1 });
    const def = await call(client, 'goto_definition', { file, line: 4, text: 'greet' });
    expect(def.isError, def.text).toBe(false);
    expect(def.json.total).toBe(1);
    expect(def.json.results['src/index.ts']).toHaveLength(1);

    const preview = await call(client, 'rename_preview', { file, line: 1, text: 'greet', newName: 'salute' });
    expect(preview.isError, preview.text).toBe(false);
    expect(readFileSync(file).equals(original)).toBe(true); // a preview writes nothing
    // the tool result is a bounded SUMMARY of the staged edit, not the edit itself
    expect(preview.json).toMatchObject({ workspaceId: 'ws_1', totalFiles: 1, truncated: false, diffTruncated: false, diagnosticsBeforeCount: 0 });
    expect(preview.json.files).toEqual([{ fileName: 'src/index.ts', changes: 2 }]);
    expect(preview.json).not.toHaveProperty('fileChanges');
    const editId = preview.json.editId as string;

    // mutating tools never guess the workspace: omitting it is rejected before anything runs
    const noWs = await call(client, 'rename_apply', { editId });
    expect(noWs.isError).toBe(true);
    // Every writer's schema requires workspaceId, so input validation refuses first; the registry's
    // coded WorkspaceIdRequired (pinned in workspace-registry.test.ts) is defense in depth behind it.
    expect(noWs.text).toMatch(/^Input validation error: .* at workspaceId$/);
    // an unknown id is a coded registry failure that names what IS loaded
    const unknownWs = await call(client, 'rename_apply', { workspaceId: 'ws_nope', editId });
    expect(unknownWs.isError).toBe(true);
    expect(unknownWs.text).toBe('UnknownWorkspaceError: Unknown workspaceId: ws_nope. Loaded: ws_1 [UnknownWorkspace]');
    expect(readFileSync(file).equals(original)).toBe(true);

    const applied = await call(client, 'rename_apply', { workspaceId: 'ws_1', editId });
    expect(applied.isError, applied.text).toBe(false);
    expect(applied.json).toMatchObject({ sequence: 1, warnings: [] });
    // writer results carry workspace-relative files, like rename_preview's summary
    expect(applied.json.files).toEqual(['src/index.ts']);
    expect(applied.json).not.toHaveProperty('external');
    expect(readFileSync(file, 'utf8')).toContain('export function salute(');

    // the compiler behind the server sees the applied text (invalidate seam, end to end)
    const after = await call(client, 'document_symbols', { file });
    expect(after.json.symbols.map((s: { name: string }) => s.name)).toContain('salute');

    const reverted = await call(client, 'revert_last_apply', { workspaceId: 'ws_1' });
    expect(reverted.isError, reverted.text).toBe(false);
    expect(reverted.json).toMatchObject({ sequence: 1, files: ['src/index.ts'], warnings: [] });
    expect(readFileSync(file).equals(original)).toBe(true);
    const back = await call(client, 'document_symbols', { file });
    expect(back.json.symbols.map((s: { name: string }) => s.name)).toContain('greet');

    expect((await call(client, 'workspace_close', { workspaceId: 'ws_1' })).json).toEqual({ closed: 'ws_1' });
    expect((await call(client, 'workspace_list')).json.workspaces).toEqual([]);
  });

  it('reports tool failures as readable results, not protocol errors, and keeps serving', async ({ onTestFinished }) => {
    const refused = createRefusedWorkspace();
    onTestFinished(() => rmSync(refused.root, { recursive: true, force: true }));
    client = await connect();
    const rel = await call(client, 'workspace_load', { path: 'tsconfig.json' });
    expect(rel.isError).toBe(true);
    expect(rel.text).toMatch(/ABSOLUTE/);
    expect(rel.text).toMatch(/^WorkspaceLoadError: /); // the error class survives to the client
    const none = await call(client, 'document_symbols', { file: join(root, 'src/index.ts') });
    expect(none.isError).toBe(true);
    expect(none.text).toBe('NoWorkspaceLoadedError: No workspace is loaded; call workspace_load first. [NoWorkspaceLoaded]');
    const unsupported = await call(client, 'workspace_load', { path: refused.tsconfigPath });
    expect(unsupported.isError).toBe(true);
    expect(unsupported.text).toContain(`; found ${REFUSED_TS_VERSION} (`);
    expect(unsupported.text).toContain('use `tsc --noEmit` and text search');
    expect(unsupported.text).toContain('Retrying workspace_load will not help'); // worker-side errors cross IPC as attributable messages ([ws_1] ...)
    // ...and carry their class name plus a structured code, so a client can branch on the failure.
    expect(unsupported.text).toMatch(/^TsUnsupportedVersionError: \[ws_\d+\] typescript supported range/);
    expect(unsupported.text).toMatch(/\[TsUnsupportedVersion\]$/);
    // A host error whose class is not in core/error-codes.ts has no code and keeps its text exactly.
    expect(rel.text).not.toMatch(/\]$/);
    expect((await call(client, 'server_info')).isError).toBe(false); // still alive
  });

  it('a tsconfig with zero file-bearing projects fails workspace_load as EmptyGraph', async () => {
    const empty = join(root, 'tsconfig.empty.json');
    writeFileSync(empty, JSON.stringify({ files: [], references: [] }));
    client = await connect();
    const loaded = await call(client, 'workspace_load', { path: empty });
    expect(loaded.isError).toBe(true);
    expect(loaded.text).toMatch(/^EmptyGraphError: \[ws_\d+\] .*tsconfig\.empty\.json resolved to zero file-bearing projects \[EmptyGraph\]$/);
  });

  it('reverting with no matching applied edit is a named, coded error', async () => {
    client = await connect();
    await call(client, 'workspace_load', { path: join(root, 'tsconfig.json') });
    const last = await call(client, 'revert_last_apply', { workspaceId: 'ws_1' });
    expect(last.isError).toBe(true);
    expect(last.text).toBe('NothingToRevertError: Nothing to revert. [NothingToRevert]');
    const seq = await call(client, 'revert_apply_by_sequence', { workspaceId: 'ws_1', sequence: 99 });
    expect(seq.isError).toBe(true);
    expect(seq.text).toBe('UnknownApplySequenceError: No applied edit with sequence 99 [UnknownApplySequence]');
  });

  it('rejects an undeclared argument by name instead of silently dropping it', async () => {
    client = await connect();
    const file = join(root, 'src/index.ts');
    // `filter` is a plausible misspelling of `only`: it must not succeed unfiltered.
    const refs = await call(client, 'find_references', { file, line: 3, text: 'use', filter: 'writes' });
    expect(refs.isError, refs.text).toBe(true);
    expect(refs.text).toMatch(/^InvalidArgument: unknown argument\(s\) filter for find_references; valid: /);
    expect(refs.text).toMatch(/\bonly\b/);
    expect(refs.text).toMatch(/\bworkspaceId\b/);
    // Rejected before anything runs, even with a required key missing.
    const bogus = await call(client, 'rename_apply', { editId: 'x', bogus: 1 });
    expect(bogus.isError, bogus.text).toBe(true);
    expect(bogus.text).toMatch(/unknown argument\(s\) bogus for rename_apply; valid: .*\beditId\b/);
    // Controls: declared keys still work, and a wrong-type declared key keeps the SDK's wording.
    expect((await call(client, 'server_info', {})).isError).toBe(false);
    const wrongType = await call(client, 'find_references', { file, line: 'three', text: 'use' });
    expect(wrongType.isError).toBe(true);
    expect(wrongType.text).toBe('Input validation error: Invalid arguments for tool find_references: Invalid input: expected number, received string at line');
    const arrayType = await call(client, 'project_diagnostics', { files: [7] });
    expect(arrayType.isError).toBe(true);
    expect(arrayType.text).toBe('Input validation error: Invalid arguments for tool project_diagnostics: Invalid input: expected string, received number at files[0]');
    const multipleTypes = await call(client, 'find_references', { file: 7, line: 'three', text: false });
    expect(multipleTypes.isError).toBe(true);
    expect(multipleTypes.text).toBe(
      'Input validation error: Invalid arguments for tool find_references: Invalid input: expected string, received number at file\n' +
      'Invalid input: expected number, received string at line\n' +
      'Invalid input: expected string, received boolean at text',
    );
  });

  it('refuses a cap or diffLimit above its maximum and accepts the maximum itself', async () => {
    client = await connect();
    const file = join(root, 'src/index.ts');
    await call(client, 'workspace_load', { path: join(root, 'tsconfig.json') });
    const position = { file, line: 1, text: 'greet' };
    const rename = { ...position, newName: 'salute' };
    for (const [tool, args, key, max] of [
      ['find_references', position, 'cap', 500],
      ['get_syntax_tree', { file }, 'cap', 1000],
      ['rename_preview', rename, 'cap', 500],
      ['rename_preview', rename, 'diffLimit', 100_000],
    ] as const) {
      const over = await call(client, tool, { ...args, [key]: max + 1 });
      expect(over.isError, `${tool}.${key}: ${over.text}`).toBe(true);
      expect(over.text).toBe(`Input validation error: Invalid arguments for tool ${tool}: Too big: expected number to be <=${max} at ${key}`);
      const accepted = await call(client, tool, { ...args, [key]: max });
      expect(accepted.isError, `${tool}.${key}: ${accepted.text}`).toBe(false);
    }
  });

  // The worker pids are found through a PowerShell CIM query, so this only runs on Windows.
  it.skipIf(process.platform !== 'win32')('a hard worker crash is contained: the server keeps answering and the workspace can be reloaded', async () => {
    client = await connect();
    const tsconfig = join(root, 'tsconfig.json');
    const file = join(root, 'src/index.ts');
    await call(client, 'workspace_load', { path: tsconfig });
    // No tool exposes the crash hook; killing the worker from outside is what an OOM looks like.
    const pids = await workerPids(serverPids.get(client)!, 10_000);
    expect(pids.length).toBeGreaterThan(0);
    for (const pid of pids) process.kill(pid);
    // Wait for the server to notice the exit (no fixed sleep): poll until the workspace reports not running.
    const deadline = Date.now() + 10_000;
    for (;;) {
      const listed = (await call(client, 'workspace_list')).json.workspaces as { running: boolean }[];
      if (listed.length === 1 && listed[0]!.running === false) break;
      if (Date.now() > deadline) throw new Error(`worker still reported running 10 s after being killed: ${JSON.stringify(listed)}`);
      await new Promise((r) => setTimeout(r, 50));
    }
    const dead = await call(client, 'document_symbols', { file });
    expect(dead.isError).toBe(true);
    expect(dead.text).toMatch(/^WorkerNotRunningError: The worker for ws_1 is not running \(it may have crashed\)\. Call workspace_load again with .*tsconfig\.json\. \[WorkerNotRunning\]$/);
    expect((await call(client, 'server_info')).isError).toBe(false);
    const reload = await call(client, 'workspace_load', { path: tsconfig });
    expect(reload.json.workspaceId).toBe('ws_1');
    expect((await call(client, 'document_symbols', { file })).isError).toBe(false);
  });

  it('TS_MCP_READONLY=1 hides every mutating tool from the client and refuses to call one', async () => {
    client = await connect({ TS_MCP_READONLY: '1' });
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    expect(names).not.toContain('rename_apply');
    expect(names).not.toContain('revert_last_apply');
    expect(names).not.toContain('revert_apply_by_sequence');
    expect(tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
    expect(names).toContain('rename_preview');

    const file = join(root, 'src/index.ts');
    await call(client, 'workspace_load', { path: join(root, 'tsconfig.json') });
    const p = await call(client, 'rename_preview', {
      file,
      line: 1,
      text: 'greet',
      newName: 'salute',
    });
    expect(p.isError, p.text).toBe(false); // previewing is allowed in read-only mode
    // Hidden writers use the same unknown-tool protocol refusal as unregistered names.
    // The apply-layer refusal remains pinned by test/rename.test.ts and test/runtime.test.ts.
    await expect(client.callTool({ name: 'rename_apply', arguments: { workspaceId: 'ws_1', editId: p.json.editId } })).rejects.toMatchObject({
      code: ErrorCode.InvalidParams,
      message: 'MCP error -32602: MCP error -32602: Tool "rename_apply" not found; call tools/list for available tools.',
    });
    expect(readFileSync(file, 'utf8')).toContain('greet(');
    expect(readFileSync(file, 'utf8')).not.toContain('salute');
  });
});

// Worker processes are children of THIS test's server process (other test files run their own
// workers concurrently, so never match by command line alone).
async function workerPids(serverPid: number, timeout: number): Promise<number[]> {
  const { execFileSync } = await import('node:child_process');
  if (process.platform !== 'win32') {
    const out = execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8', timeout });
    return out.trim().split('\n').map((line) => line.trim().split(/\s+/).map(Number))
      .filter(([, ppid]) => ppid === serverPid).map(([pid]) => pid!);
  }
  const out = execFileSync(
    'powershell',
    ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "ParentProcessId=${serverPid}" | Where-Object { $_.CommandLine -like '*worker*entry.js*' } | ForEach-Object { $_.ProcessId }`],
    { encoding: 'utf8', timeout },
  );
  return out.split(/\s+/).filter(Boolean).map(Number);
}

function pidAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false;
    throw error;
  }
}

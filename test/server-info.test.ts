import { describe, expect, it } from 'vitest';
import { MIN_TS_VERSION, MAX_TS_VERSION } from '../src/compiler/resolve-typescript.js';
import { SERVER_INSTRUCTIONS, serverInfoTool } from '../src/tools/server-info.js';

const expectedRange = `>=${MIN_TS_VERSION} <${MAX_TS_VERSION}`;

describe('server_info', () => {
  it('reports name, version, protocol and the supported TypeScript range', () => {
    const out = serverInfoTool.run();
    expect(out.name).toBe('tsc-backed-mcp');
    expect(out.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(out.protocol).toBe('stdio');
    expect(out).toMatchObject({ supportedTypeScriptRange: expectedRange });
  });

  it('is declared read-only', () => {
    expect(serverInfoTool.readOnly).toBe(true);
  });
});

describe('SERVER_INSTRUCTIONS', () => {
  it('states the supported TypeScript range', () => {
    expect(SERVER_INSTRUCTIONS.split('\n')).toContain(
      `- Supported workspace TypeScript versions are ${expectedRange}.`,
    );
  });
});

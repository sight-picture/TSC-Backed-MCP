import { describe, expect, it } from 'vitest';
import { serverInfoTool } from '../src/tools/server-info.js';

describe('server_info', () => {
  it('reports name, version and protocol', () => {
    const out = serverInfoTool.handler();
    expect(out.name).toBe('tsc-backed-mcp');
    expect(out.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(out.protocol).toBe('stdio');
  });

  it('is declared read-only', () => {
    expect(serverInfoTool.readOnly).toBe(true);
  });
});

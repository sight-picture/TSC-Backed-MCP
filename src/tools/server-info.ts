import type { ToolDescriptor } from './types.js';

export const SERVER_NAME = 'tsc-backed-mcp';
export const SERVER_VERSION = '0.1.0';

export const serverInfoTool = {
  name: 'server_info',
  readOnly: true,
  description: 'Server name, version and transport.',
  inputSchema: {},
  handler(): { name: string; version: string; protocol: string } {
    return { name: SERVER_NAME, version: SERVER_VERSION, protocol: 'stdio' };
  },
  run(): unknown {
    return serverInfoTool.handler();
  },
} satisfies ToolDescriptor & { handler(): unknown };

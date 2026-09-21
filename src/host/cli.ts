#!/usr/bin/env node
import { main } from './server.js';

main().catch((e: unknown) => {
  // stdout is the protocol channel; diagnostics go to stderr.
  process.stderr.write(`tsc-backed-mcp failed to start: ${e instanceof Error ? e.stack ?? e.message : String(e)}\n`);
  process.exit(1);
});

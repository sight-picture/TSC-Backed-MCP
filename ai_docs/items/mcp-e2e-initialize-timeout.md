# mcp-e2e-initialize-timeout — Find why one stdio initialize exceeded 10 s

**row:** `mcp-e2e-initialize-timeout` · **pri:** `Low` · **size:** `S` · **verified:** `fc5f8cd8e007abfa24db7e06fd1d05095f2590cd`

## Anchors

- `test/mcp-e2e.test.ts`

## Acceptance

- [ ] The cause of the timeout is established from a captured log, or the row closes after loaded runs show no recurrence.

## Evidence

- Pre-existing or unknown, P2. One full run failed "pure stdin EOF ... (loaded=false)" with "Raw MCP request timed out: initialize"; it passed on base and in two later runs while several suites ran at once. Cause not established; not a proven flake.

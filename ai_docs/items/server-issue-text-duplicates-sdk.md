# server-issue-text-duplicates-sdk — Use the SDK's zod issue formatter

**row:** `server-issue-text-duplicates-sdk` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/host/server.ts`
- `test/mcp-e2e.test.ts`

## Acceptance

- [ ] `issueText` is removed and the tools/call handler formats validation failures with the SDK's own `getParseErrorMessage` (exported from the SDK's server zod-compat module), or a shared helper that matches it exactly and is pinned by a test.
- [ ] The comment claiming wrong-type errors read "exactly as before" is corrected (the `MCP error -32602:` prefix is gone).
- [ ] The e2e wrong-type assertion still passes.

## Evidence

- HEAD `d072491` `src/host/server.ts:31` `function issueText(issues: readonly z.core.$ZodIssue[]): string` reimplements the SDK's `getDotPath`/`getParseErrorMessage` (`node_modules/@modelcontextprotocol/sdk/dist/esm/server/zod-compat.js:122-153`) and already differs on empty paths ("object root"). implementation-reviewer on PR #73, backlog-remediate 20260924T150322Z.

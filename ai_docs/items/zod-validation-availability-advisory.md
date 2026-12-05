# zod-validation-availability-advisory — Patch Zod validation memory exhaustion

**row:** `zod-validation-availability-advisory` · **pri:** `Critical` · **size:** `M`

## Anchors

- `package.json`
- `package-lock.json`

## Acceptance

- [ ] Raise the direct Zod dependency floor and regenerate the lock with a compatible release at or above 4.6.6.
- [ ] Verify the affected advisory is absent from the audited lock. Run the required Windows and Ubuntu gate on the PR head.

## Evidence

- Pre-existing, L2, P0 (I3). MCP tool registration (`src/host/server.ts:68`) passes caller-controlled collection inputs through the affected validator (`src/tools/symbol-search.ts:15`, `src/tools/project-diagnostics.ts:17`). Unbounded issue allocation can terminate the stdio server and interrupt loaded workspaces.
- Base `b093ed6` directly requests Zod ^4.6.5 and locks 4.6.5. Dependency audit and the GitHub advisory identify GHSA-mrhx-c7xc-m3w5 and the patched release 4.6.6.
- Operator approved the patch in the lane-mode chat.

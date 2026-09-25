# agents-md-stale-facts — Correct stale facts in AGENTS.md

**row:** `agents-md-stale-facts` · **pri:** `Low` · **size:** `S`

## Anchors

- `AGENTS.md`

## Acceptance

- [ ] The repo-status line matches reality (private GitHub remote, unpublished).
- [ ] The ceiling value matches `test/structural/read-surface.test.ts` (or the sentence stops restating the number).

## Evidence

- HEAD `AGENTS.md:56` "This is a **private repo** (no remote, not published)." while `git remote -v` shows github.com/darylmcd/TSC-Backed-MCP; `AGENTS.md:110` "(23800; raising it is an operator decision)" vs `test/structural/read-surface.test.ts:24` `const TOOLS_LIST_BYTES_CEILING = 21548;`.

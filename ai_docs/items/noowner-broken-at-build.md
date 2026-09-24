# noowner-broken-at-build — Name broken projects when a file has no owner

**row:** `noowner-broken-at-build` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/worker/context.ts`

## Acceptance

- [ ] A position request on a file of a project that was already broken when the graph was built (no host, so no owner) answers with an error naming the broken tsconfig(s), not a bare NoOwner listing only healthy projects.
- [ ] A test in test/broken-tsconfig.test.ts pins it.

## Evidence

- Since the S1 fix wave a non-root sibling broken at build is skipped (`buildProjects` onBroken); its files then resolve to `NoOwner` in `ownerOf` (`src/worker/context.ts`), whose message lists only the healthy projects, so an agent is not told the real cause. `failed` on fan-outs and `workspace_load` does name it. — S1 final fix wave (2026-09-23).
Field test 2026-09-24: reproduced on a Firewall-Analyzer client copy — tsconfig.node.json broken before the first load; symbol_info on e2e/uses-src.test.ts answers 'NoOwnerError ... Registered: tsconfig.app.json' although workspace_load itself listed tsconfig.node.json in failed[].

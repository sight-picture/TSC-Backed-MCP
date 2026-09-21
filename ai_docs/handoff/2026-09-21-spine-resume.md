# Resume prompt — TSC-Backed-MCP spine, Tasks 7(review)–20

Checkpointed 2026-09-21 at operator-reported context 73% of 1M. Paste the block below into a
fresh session whose working directory is `C:/Code-Repo/TSC-Backed-MCP`.

---

## State at checkpoint (verified, not remembered)

| Item | Value |
|---|---|
| Repo | `C:/Code-Repo/TSC-Backed-MCP` (new, private, no remote) |
| Branch | `feat/spine-tasks-2-12`, base `main` @ `5d2bf00` |
| HEAD | `ca06882` |
| Working tree | clean (0 dirty) |
| Suite | **53 passed / 7 files**, `tsc -p tsconfig.json --noEmit` exit 0 |
| Spec | `ai_docs/design/2026-09-21-tsc-mcp-design.md` |
| Plan | `ai_docs/plans/2026-09-21-tsc-mcp-spine.md` (20 tasks) |
| Ledger | `ai_docs/handoff/2026-09-21-spine-ledger.md` — **read this first; it is the recovery map.** Committed copy of the SDD ledger; the live working copy at `.superpowers/sdd/2026-09-21-tsc-mcp-spine/progress.md` is git-ignored and may be gone. Append new entries to the live copy and re-sync this one at the next checkpoint. |

Commits on branch, oldest first: `9ee8d96` `9ea05f8` `3773bf4` `2764dce` `5985fcf` `a050d60`
`ade535d` `e1eea49` `627e5ba` `7e43af4` `ca06882`.

## Task status

| Task | State |
|---|---|
| 1 scaffold | complete `5d2bf00` (done inline, pre-branch) |
| 2 TsApi port + dynamic TS resolution | complete `5d2bf00..9ea05f8`, 1 fix round |
| 3 tsconfig graph + cycle detection | complete `9ea05f8..3773bf4` |
| 4 ownership routing | complete `3773bf4..2764dce` |
| 5 workspace registry | complete `2764dce..5985fcf` |
| 6 path containment | complete `5985fcf..627e5ba`, **3 fix rounds** |
| **7 splice + types** | **implemented `627e5ba..ca06882`; reviewed; ONE CRITICAL OPEN — fix round 1 is your first action** |
| 8–12 | not started |
| 13–20 | reserved for inline execution (operator's instruction), not subagents |

## FIRST ACTION — Task 7 fix round 1 (a real silent-corruption bug)

The task review completed. Verdict: **spec ❌ / changes requested — 1 Critical, 1 Important,
1 Minor.** Eleven tests were green and the guard looked right; the bug was found by tracing the
condition rather than reading the passing test. Resume the T7 implementer (rounds 1–3 resume the
original) or dispatch fresh with the brief + report paths.

### CRITICAL — `src/core/splice.ts:29-36`, overlap guard has a hole; output is silently corrupted

The guard compares only **adjacent pairs** after sorting. That is mathematically sufficient for
pure interval overlap by transitivity — *except* the zero-length exemption breaks the transitive
chain. A zero-length change sitting between two overlapping real spans absorbs the check, and both
real spans slip through unflagged.

Traced counter-example against the committed algorithm, 20-char source:

```
A = {start:0, length:10, newText:'AAAA'}
Z = {start:5, length:0,  newText:'ZZZZ'}   // strictly inside A
B = {start:6, length:3,  newText:'BBBB'}   // also inside A

sorted descending -> [B, Z, A]
pair(B,Z): earlierEnd=5, later.start=6  -> no overlap (correct)
pair(Z,A): earlierEnd=10 > later.start=5 -> WOULD flag, but later.length===0 exempts it
A vs B never compared directly (B nested inside A)
=> output "AAAABBBBjklmnopqrst" — corrupted, no error thrown
```

Even two spans reproduce it: a zero-length insertion whose offset falls strictly *inside* (not at a
boundary of) a real replacement span is accepted and corrupts the output. **No existing test covers
this** — none uses 3+ changes, and none places a zero-length change in a real span's interior.

Note the round-2 report concludes "no implementation defect found". That conclusion does not hold;
its discrimination matrix was thorough on sort-order bugs and never probed the zero-length
exemption.

**Fix (reviewer's, and I concur): running-max-end sweep.** Sort ascending by start. Track
`runningMaxEnd` over **real (non-zero-length) spans only**. For a real span, flag if
`span.start < runningMaxEnd`. For a zero-length span, flag if `runningMaxEnd > span.start`
(strict, so boundary equality stays legal). Update `runningMaxEnd` only from real spans. Add a
regression test with 3+ changes including a zero-length change nested strictly inside a real span,
and confirm it fails against the current adjacent-pair code before fixing.

### IMPORTANT — `src/core/splice.ts:17`, negative `span.length` is unvalidated

A negative length passes the bounds check trivially, because `start + length` *shrinks* and is
never `> source.length`. Traced: `{start:5, length:-2}` on a 10-char source yields
`out.slice(0,5) + newText + out.slice(3)`, duplicating characters 3–4. `TextChange` is a cross-task
contract that Task 11 constructs from upstream sources, so this is live rather than theoretical.
**Fix:** add `|| c.span.length < 0` to the existing bounds-check condition.

### MINOR (deferred, do not fix) — no test exercises `span.start < 0`.

### Already verified correct by the reviewer — do not re-litigate

- Same-offset ruling `'aXYb'` shipped as ruled.
- Out-of-range bound uses `>` not `>=`, so a span ending exactly at `source.length` is correctly
  accepted; the deletion-to-EOF test genuinely exercises that boundary.
- CRLF test is legitimate — it would fail against a line-ending-normalising implementation.
- `types.ts` shapes are complete and correctly typed for the Task 8 (`Diagnostic`) and Task 11
  (`EditPreview`, `UndoRecord`, `FileChange`, `TextChange`) consumers.
- The round-2 RED run is genuine — the reviewer re-derived all three failure messages by hand and
  got byte-identical output to the report.
- The descending-order test structurally cannot detect a missing sort; the ascending/descending
  pair together proves order-invariance, which is the property that matters.

After the fix: scoped re-review over the fix range only
(`review-package PLAN ca06882 HEAD`), then Task 7 is complete.

## Then continue the loop: Tasks 8–12

Process is `superpowers:subagent-driven-development`, already loaded and followed. Per task:
record BASE → `scripts/task-brief PLAN N` → dispatch implementer → review package → task reviewer
→ fix rounds (resume the same implementer for rounds 1–3) → scoped re-review → ledger completion.
Briefs for T3–T12 are already generated in the workspace directory.

| Dispatch | Tasks | Model | Note |
|---|---|---|---|
| next | 8 + 9 | haiku | batch: diagnostics-delta + caps, both pure transcription. T8 needs T7's `Diagnostic` type (present). |
| then | 10 | haiku | FileWriter chokepoint + hash; consumes T6's `assertWithinRoot` |
| then | 11 | sonnet | edit store: preconditions, drift refusal, undo, partial-write revert. Riskiest non-compiler logic. |
| then | 12 | haiku | mtime+size script versioning |

Then the whole-branch review on the most capable model over
`review-package PLAN $(git merge-base main HEAD) HEAD`, pointed at the ledger's deferred-minor and
parked lines.

## Carry-forwards that MUST reach the inline phase (Tasks 13–20)

These are rulings recorded in the ledger. They are not optional cleanup.

1. **Task 14 — the load-bearing routing rule is currently unenforced.** `resolveOwner`'s
   transitive-exclusion test cannot fail: the function only ever receives `ConfigNode[]`, so
   "check `fileNames`" and "count imports" are the same operation at that boundary. The rule's real
   enforcement point is `readConfigWith`, which **must** populate `fileNames` from
   `ts.parseJsonConfigFileContent().fileNames` and never from `program.getSourceFiles()`. Required:
   an integration test asserting a file reachable only via `import` is absent from `fileNames`.
2. **Task 14/15 — add an `@/*` path alias to `test/fixtures/solution/`** plus a test resolving an
   aliased import. Both real solution-style repos (`DotNet-Firewall-Analyzer/client`,
   `DotNet-Network-Documentation/frontend`) carry `compilerOptions.paths` with `@/* -> ./src/*`; the
   fixture has none, so alias resolution would ship untested against the shape two of four targets use.
3. **Task 18 — add a case asserting a 7.x-shaped module is refused by the version ceiling.** This is
   the regression test for the TS 7 discovery below.
4. **Task 14 — `ConfigNode` needs `options?: unknown` added** (Task 3 deliberately omitted it).
5. **Every dispatch must carry this instruction:** "for each test, ask whether it would fail if the
   code were wrong in the specific way the test claims to guard." Four non-discriminating tests
   appeared in this plan; the one instance caught before review was caught because of this line.

## Substrate fact discovered mid-run — spec and plan already amended

`typescript@7.0.2` exports **two keys total** with `./unstable/{sync,async,fs,proto,ast,...}`
subpaths. `createLanguageService`, `createProgram`, `sys`, `readConfigFile` and `ScriptSnapshot`
are all `undefined` — TS 7 is the native Go port, a wholly different API. Supported range is
therefore `>=5.6.0 <7.0.0`, and port validation probes a **constructed LanguageService instance**,
never the mere presence of the factory. Check order: range → factory exists → instance members.
All four target repos are 5.6–6.0, so the substrate choice holds for v1.

## Environment notes that cost time to learn

- `du` under Git Bash **undercounts badly** on this volume (reported AppData as 67 GB against a true
  159.4 GB). Use PowerShell `Get-ChildItem -Recurse -Force -File | Measure-Object -Sum Length` for
  any size claim.
- Inline `node -e` / `python -c` one-liners are blocked by a hook; write a `.mjs` to the scratchpad.
- Implementers commit with `git add -A` unless told otherwise. **Commit controller doc edits before
  dispatching**, or they ride along in the implementer's commit — happened twice (`9ea05f8`, `2764dce`).
- Dispatches must say: stage only your own files with explicit paths, never `git add -A`.

## Operator preferences observed

- Terse, direct. Lead with the answer.
- Verify rather than assert; state what was actually run.
- Follow-on work goes to `ai_docs/backlog.md` rows, never task chips.
- Commit only when asked; nothing here has been pushed and there is no remote.

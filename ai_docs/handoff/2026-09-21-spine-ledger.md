# SDD ledger — plan: ai_docs/plans/2026-09-21-tsc-mcp-spine.md

Spec: `ai_docs/design/2026-09-21-tsc-mcp-design.md` (reachable, read).
Scope of this run: Tasks 2–12. Task 1 done inline, commit `5d2bf00`.
Tasks 13–20 are reserved for inline execution by the controller, per operator instruction.
Branch: `feat/spine-tasks-2-12` (base `main` @ `5d2bf00`).

Ruling: feature branch in place, not a git worktree — the repo was created minutes ago,
has no remote and no peer sessions, and the session's cwd was just moved into it; a worktree
would add path indirection for no isolation benefit. `main` still stays clean.
Cost if wrong: a peer session opening this repo could collide on branch switches. Low.

## Pre-flight conflict scan

### Cross-task pairs (shared file or interface)

| Pair | Produces → consumes | Finding |
|---|---|---|
| T3 → T4 | `ConfigNode {path, references, fileNames}` → `resolveOwner` | Clean. T4's tests use exactly those three fields. |
| T7 → T8 | `Diagnostic {file, code, message, start?}` → `diagnosticsDelta` | Clean. |
| T7 → T11 | `TextChange`/`FileChange`/`EditPreview`/`UndoRecord`, `applyChanges` → `EditStore` | Clean. T11's fixture builds all seven `EditPreview` fields. |
| T6 → T10 | `assertWithinRoot`, `PathEscapeError` → `FileWriter` | Clean. |
| T10 → T11 | `hashContent`, `FileWriter` shape → `EditStore`/`EditIo` | Clean. Note `src/core/hash.ts` is created by T10 despite living in `core/`. |
| T2 ∥ T12 | both under `src/compiler/`, no shared symbol | Clean, no overlap. |
| T5, T9 | standalone; consumed by T13–T15 (inline) | Clean. |
| T3 → T14 (inline) | `ConfigNode` gains `options?: unknown` | Out of this run's scope; flagged so T3's implementer does not treat it as missing. |

### Per-task self-consistency

| Task | Finding |
|---|---|
| T2 | Clean. The `__ls` probe branch and `hasLanguageServiceMember` fall-through agree for both the real module (members live on instances) and the fake (members on `__ls`). |
| T3 | Clean. Solution-root exclusion (`fileNames.length > 0`), diamond dedup and cycle slice all match their assertions. |
| T4 | Clean. |
| T5 | Clean. |
| T6 | Clean, but two assertions (path-case and drive-letter case) are **win32-only** by construction. Acceptable: the spec targets this Windows machine. |
| **T7** | **CONFLICT — see ruling below.** |
| T8 | Clean. Duplicate-counting arithmetic verified by hand (2 before / 1 after ⇒ 1 removed, 0 added). |
| T9 | Clean. |
| T10 | Clean. |
| T11 | Clean. Partial-write revert verified by hand: `wrote=[a,b]`, `failedAt=c`, revert touches only a and b. |
| T12 | Clean. Both same-size and same-mtime fixtures are genuinely equal-length / equal-stamp. |

### Ruling on the T7 conflict

The test `handles two insertions at the same offset deterministically` expects `'aYXb'`
and comments "the later-listed one ends up outermost". The implementation sorts equal
spans by descending original index, which applies the later-listed change first and
therefore yields `'aXYb'` — first-listed insertion leftmost.

Ruling: **keep the implementation, correct the test to `'aXYb'` and reword its comment.**
Determinism is the contract that matters; of the two deterministic orders, "first-listed
insertion appears first in the output" is the less surprising one for a caller assembling
changes in source order. The implementer is instructed to make this change and to say so
in its report.
Cost if wrong: only the rare two-zero-length-insertions-at-one-offset case; a consumer
depending on the opposite order would see the two inserted strings swapped.

## Progress

Dispatch plan (8 dispatches for 11 tasks; batching respects the dependency order
T3→T4, T7→T8, T6→T10, T7+T10→T11):

| # | Tasks | Model | Why |
|---|---|---|---|
| 1 | T2 | sonnet | dynamic require + semver + eager port validation; fiddly, not transcription |
| 2 | T3 | sonnet | graph algorithm + real tsconfig parsing + fixture creation |
| 3 | T4 | haiku | single pure file, complete code in brief |
| 4 | T5 + T6 | haiku | two standalone pure core utilities, complete code, no interdependency |
| 5 | T7 | sonnet | highest-consequence algorithm; carries the pre-flight ruling |
| 6 | T8 + T9 | haiku | pure transcription; T8's dep on T7 satisfied by then |
| 7 | T10 | haiku | single file over T6's helper |
| 8 | T11 | sonnet | state machine + partial-write revert; the riskiest non-compiler logic |
| 9 | T12 | haiku | single pure file |

T2: dispatched (BASE 5d2bf00, sonnet). Briefs for T3–T12 pre-generated.

T2: DONE (commit 9ee8d96, 7 tests, tsc clean). Two implementer concerns, both accepted as
legitimate. Concern 2 (`"types": ["node"]` added to tsconfig.json) carries a cross-task
consequence the implementer could not see:

Ruling: accept the tsconfig change — `node:*` ambient declarations genuinely do not resolve
under tsc 7.0.2 without it, and they verified with an independent repro. BUT `types` is a
whitelist, so it suppresses `@types/diff`, which Task 16 needs for `createTwoFilesPatch` in
`src/compiler/edits.ts`. Carry into the inline phase: Task 16 must extend this to
`"types": ["node", "diff"]`. Cost if wrong: Task 16's typecheck fails loudly and is fixed in
one line — no silent breakage.

CORRECTION to the ruling above — I verified it instead of trusting it, and it was wrong.
Probe: a file importing `createTwoFilesPatch` from 'diff' under `"types": ["node"]`
typechecks clean (tsc exit 0). `types` gates only AUTOMATIC inclusion of `@types/*` ambient
globals; an explicit `import ... from 'diff'` still resolves `@types/diff` via ordinary module
resolution. So Task 16 needs NO tsconfig change, and nothing is carried into the inline phase.
The tsconfig change stands on its own merits (node:* ambients genuinely need it).
Superseded ruling withdrawn; do not act on it.

T2 review: spec ✅ / quality CHANGES REQUESTED — 1 Critical, 2 Minor. Reviewer verified the
manifest member-by-member against the real 5.6.3 `typescript.d.ts`, and correctly attributed
the Critical to MY brief text (task-2-brief.md:199-205), not to the implementer.

Critical (valid): `hasLanguageServiceMember` ignores its `member` argument for any real
typescript module, returning true whenever `createLanguageService` exists. So `missing` is
always `[]` in production and the eager validation is a no-op — defeating the spec requirement
it exists to satisfy.

Ruling: FIX. The spec is the binding authority and demands eager validation that lists every
missing member; the brief's snippet does not deliver it. Plan text loses to spec.
Cost if wrong: none identified — the fix strictly widens what validation catches.

I independently verified the reviewer's most alarming sub-claim, because it bears on the
design and not just this task. CONFIRMED and it is bigger than Task 2:

  typescript@7.0.2 exports 2 keys total, with `./unstable/{sync,async,fs,proto,ast,...}`
  export subpaths. createLanguageService / createProgram / sys / readConfigFile / ScriptSnapshot
  are ALL undefined. TS 7 is the native Go port with a completely different API.
  Contrast: 5.6.3 exposes createLanguageService as a function.

Ruling: add an UPPER bound to the supported range — `>=5.6.0 <7.0.0` — and validate the
factory's existence before probing instance members. The spec set a floor and no ceiling, which
under decision 3 means a target repo upgrading to TS 7 would load a module with none of the
TsApi surface. All four current targets are 5.6-6.0, so v1's substrate choice remains sound for
its stated scope; this is about failing attributably rather than confusingly when that changes.
Amending the design spec accordingly — a discovered fact about the substrate outranks the
plan's silence. Cost if wrong: a workspace on a future 7.x that DID restore the classic API
would be refused until the ceiling is raised; a one-line change, and loud rather than silent.

Minor (valid, accepted): `cmpSemver` returns NaN on prerelease segments, so a `-beta` below the
floor would not be rejected. Folded into the same fix round.
Minor (tsconfig scope excursion): no action — disclosed, verified, narrowly scoped.

T2: fix round 1/5 dispatched to the original implementer (context intact), returned
commit 9ea05f8 — 11 tests, tsc clean, red-before-green confirmed on the Critical.
Scoped re-review dispatched over 9ee8d96..9ea05f8.

Controller action (prevents the stale constraint propagating): the plan's Global Constraints
said "floor 5.6, refuse below it" with no ceiling. Amended to the range `>=5.6.0 <7.0.0` plus
the instance-probe rule and the check ordering, so the nine remaining task briefs carry the
corrected constraint. Briefs for T3-T12 were pre-generated BEFORE this edit and therefore
still embed the old wording — but Global Constraints travel in the dispatch prompt, not the
brief, so each dispatch will carry the corrected text. No brief regeneration needed.

Note for the inline phase: T18's matrix installs 5.6.3/5.9.3/6.0.3, all in range, so no change
there — but it should gain a case asserting a 7.x-shaped module is refused by the ceiling.
T2: fix round 1/5 (3 addressed, 0 open; commits 9ee8d96..9ea05f8)
T2: complete (commits 5d2bf00..9ea05f8, review clean)

T3: DONE (commit 3773bf4, 16/16 suite, tsc clean, no implementer concerns). Fixtures verified
present on disk: flat/{tsconfig.json,src/index.ts} and
solution/{tsconfig.json,tsconfig.app.json,tsconfig.node.json,src/app.ts,vite.config.ts}.
Task review dispatched over 9ea05f8..3773bf4, with three specific algorithm questions raised:
self/two-node/long-path cycles, diamond-visited-once (an uncleared on-path set would report a
false cycle), and whether the `fileNames.length > 0` exclusion drops a file-bearing intermediate
project that also carries references (the common monorepo shape).
T3 review: spec ✅ / quality APPROVED, 0 Critical, 0 Important. Reviewer hand-traced all three
algorithm risks I raised and found each correct: self-reference yields [a,a]; a cycle reached via
a longer path slices from the true entry point and does not implicate the root; the diamond is
visited once because `done` is populated only after the subtree finishes and `onPath` pops; and
the `fileNames.length > 0` check runs BEFORE the reference walk, so a file-bearing intermediate
with its own references is retained AND still traversed.

⚠️ item resolved by me (controller holds the cross-repo context): fixture faithfulness. Compared
against both real solution-style roots. Faithful in every load-bearing respect — `files: []` plus
references to `./tsconfig.app.json` and `./tsconfig.node.json`. One real omission: both live roots
carry `compilerOptions.paths` with an `@/* -> ./src/*` alias; the fixture has none.

Ruling: NOT a T3 fix-loop item. T3's brief specified the fixture contents verbatim and the
implementer followed them; T3's own tests never load the fixtures (resolveGraph is pure, driven by
a fake reader). The omission is a gap in MY brief that first bites in the inline phase, where
Task 14/15 use these fixtures for resolution-dependent tests and would never exercise alias
resolution — which both real solution repos rely on. Carry to the inline phase: add an `@/*` path
alias to the solution fixture and a test that resolves an aliased import.
Cost if wrong: alias resolution ships untested against the fixture shape two of four target repos
actually use.

T3: minor (deferred): brief's tests omit a self-reference-only cycle and a >2-node-path cycle;
reviewer verified both correct by trace, so coverage not correctness.
T3: minor (deferred): onPath includes/indexOf is O(n^2) worst case; irrelevant at tsconfig sizes.
T3: complete (commits 9ea05f8..3773bf4, review clean)

T4: DONE (commit 2764dce, 5/5 new + 21/21 suite, tsc clean, no concerns). Cheap tier handled
the transcription in 48s. Task review dispatched over 3773bf4..2764dce.
T4 review: spec ✅ / quality APPROVED, 0 Critical, 2 Important. Both real; neither an
implementer code defect. No fix round.

Important 1 — undisclosed unrelated change bundled in 2764dce (my plan-file edit). Verified:
2764dce carries `ai_docs/plans/...spine.md` (+3/-1) alongside the two ownership files. Checked
further and found a SECOND instance the scoped T2 re-review did not flag — my design-spec
amendment rode along in 9ea05f8.
Ruling: CONTROLLER error, not the implementer's. I edited docs and left them uncommitted in the
working tree while dispatching agents that commit with `git add -A`. No history rewrite: the
content is correct and present. Process fix adopted for the rest of this run — the controller
commits its own doc edits immediately, before the next dispatch.
Cost if wrong: two commits carry a doc line each that `git log --follow` on those docs will
attribute to an unrelated task. Cosmetic, permanent, cheap.

Important 2 — the transitive-exclusion test gives FALSE CONFIDENCE. This is the question I asked
the reviewer to check, and the answer is that my test does not pin the rule it claims to.
`resolveOwner` only ever receives `ConfigNode[]`, so no import graph is reachable inside it:
"check fileNames membership" and "count imports" are the same operation at that boundary, and the
`importer` fixture merely duplicates test 1. The real invariant lives where `ConfigNode.fileNames`
is POPULATED from the compiler.
Ruling: not a T4 code fix — the code is correct and the rule is unenforceable at this boundary.
Carry to the inline phase as a REQUIRED test in Task 14: `readConfigWith` must populate
`fileNames` from `ts.parseJsonConfigFileContent().fileNames` and never from
`program.getSourceFiles()`, with an integration test asserting a file reachable only via `import`
is absent from `fileNames`.
Cost if wrong: the load-bearing routing rule ships unenforced, and a wrong-project answer is
indistinguishable from a right one at the call site — the exact failure the design set out to
eliminate.

T4: minor (deferred): POSIX branch of `key()` never executes on this Windows-only repo; no CI
workflow exists to run it on a case-sensitive filesystem. Reviewer correctly declined to call it covered.
T4: minor (deferred): ambiguity-error candidate lists are insertion-ordered, not sorted.
T4: complete (commits 3773bf4..2764dce, review clean)

T5 review: spec ✅ / quality APPROVED. Reviewer traced both asymmetries: `resolve(undefined,
{mutating:true})` throws regardless of workspace count (write may never guess), and an unknown id
is rejected before the single-workspace convenience path. Test-pinning check requested and passed
— a plausible wrong variant (gating the unknown-id check on `mutating`) fails test 4.
T5: minor (deferred): unknown-id and no-workspace paths throw plain Error, not subclasses.
T5: complete (commits 2764dce..5985fcf, review clean)

T6 review: spec ✅ (interface) / quality CHANGES REQUESTED — 1 Important, 2 Minor.
Reviewer traced the prefix guard end to end and confirmed it IS safe: the separator-append
defeats the `C:/root-evil` vs `C:/root` trap, trailing-slash roots and exact-equality both behave,
and normalization precedes comparison so `C:/r/../other` cannot slip through as a literal string.
Test-pinning check passed — a naive startsWith-only implementation fails two of the seven tests.

Important (valid): `assertWithinRoot` is purely LEXICAL. It never calls realpath, so a junction or
symlink inside the root that resolves outside it passes the check while pointing out of the trust
boundary. The docstring claims it returns "the normalized real path", which it does not.

Ruling: FIX. This is not theoretical here on three counts: my brief's Produces block promised a
real path; the plan's own red-first table names "symlink/junction" as a trust-boundary case for
this exact component; and Task 18's layer-5 fixture step deliberately JUNCTIONS node_modules from
a primary checkout into a worktree inside a target repo — so the server will meet a junction
inside a root it is guarding. `assertWithinRoot` gates FileWriter, the single write chokepoint.
Another gap that originated in my brief, like the T2 Critical.
Cost if wrong: a write escapes the workspace root through a junction, and the one mechanism
designed to make that impossible waves it through.

Fix must be create-safe: realpath the ROOT, and for the candidate realpath its deepest EXISTING
ancestor then re-append the remaining segments — a plain realpath would ENOENT on every legitimate
new-file write, which the mutating surface needs.

T6 minor (folded into the fix): `export const _win32` is dead — nothing imports it. It came from my
brief; a brief mandating it does not make it good code.
T6 minor (folded into the fix): no regression test pins exact-equality or trailing-slash root.
T6 confirmed not covered: the POSIX branch of the case-fold helper is structurally unreachable on
this Windows machine and no CI runs it elsewhere.

T6: fix round 1/5 (3 addressed, 1 NEW Important; commits a050d60..ade535d)
Re-review traced the re-appended-tail escape I asked about and found it correctly REJECTED —
but by accident rather than design: normalization is not applied to the raw candidate before the
ancestor walk, and the `..` collapse happens only because Windows' own path canonicalization
inside existsSync/realpathSync/join absorbs it. Correct today, implicitly and non-portably.

NEW Important introduced BY the fix (src/core/paths.ts:44-52): fail-OPEN on candidate-ancestor
realpath failure. The catch swallows every error class and substitutes the UNRESOLVED lexical
path, so if the ancestor is itself a junction and realpath throws EPERM/EBUSY/ELOOP on a locked
or ACL-restricted reparse point, the junction's lexical path is treated as real — silently
re-disabling the exact protection round 1 added. Asymmetric with the root catch, which correctly
fails closed. The in-code comment ("If it fails, just normalize") is the wrong instinct for a
trust boundary.

Ruling: fix round 2. Fail CLOSED on any candidate-ancestor realpath failure — the walk already
proved that ancestor exists via existsSync, so every failure is either an access/loop error or a
TOCTOU vanish, and all of them mean "cannot verify containment". Also normalize the raw candidate
BEFORE the walk, converting the implicit OS-dependent `..` safety into an explicit guarantee.
Cost if wrong: a locked or ACL-restricted junction inside a workspace root escapes the one check
guarding FileWriter, the server's sole write chokepoint.

T6: fix round 2/5 (3 addressed, 2 open; commits ade535d..e1eea49)
Fail-closed ADDRESSED with a genuinely discriminating test (verified it would not throw under the
round-1 fallback). Root error message ADDRESSED.

Open 1 — normalize-before-walk is fixed in CODE (paths.ts:42) but its regression test is a
no-op. The test builds its candidate with `path.join(existing,'..','..','outside','file.ts')`, and
path.join normalizes internally, so the SUT is handed an already-clean fully-outside path and the
test degrades to "reject a path outside root" — which older tests already cover. It would pass
byte-for-byte against the pre-fix code.
This is the THIRD test in this run that cannot fail (T4's transitive-exclusion, T6 round-1's
implicit traversal, now this). Partly my instruction's fault: I asked for "assert the traversal
case is rejected" without specifying that the candidate must be handed over as a RAW string with
literal `..`, since any path.join-built input defeats the assertion.

Open 2 — the exported test seam is NOT acceptable as shipped. `_setRealpathForTest` /
`_resetRealpathForTest` are unconditional exports mutating module state with zero gating, on the
module that guards FileWriter. Any in-process code can replace realpath resolution wholesale and
permanently disable containment for every later write.
Ruling: env-guard is the non-negotiable minimum (`process.env.VITEST` is set automatically by
vitest, so no config change). I accepted the NEED for injection, not this implementation of it.
Cost if wrong: a single stray call disables the only containment check on the write chokepoint,
process-wide and silently.

Minor (folded in): `_getRealpathImpl` is exported and never called anywhere including the tests —
dead code introduced by this very diff, the same shape as the `_win32` export round 1 removed.

Controller independent verification of T6 after round 3 (the ordering property no single test
asserts): traced assertWithinRoot end to end. Order is realpath(root) fail-closed →
normalizePath(candidate) FIRST → walk to deepest existing ancestor → realpath(ancestor)
fail-closed → re-append tail + normalize → separator-append prefix guard → return normalized.
Intact; no round reordered it, and the explicit normalize-first removed the OS-dependent
implicit safety.

T6: minor (deferred, found by me not the reviewer): `resolveRealPath`'s early return
`if (!current || current === '.' || current === '')` yields a NON-realpathed path. Unreachable for
absolute candidates (dirname of a drive root returns itself, so `current` stays absolute and
truthy), and for a RELATIVE candidate it returns a relative path that then fails the prefix guard
downstream — so it fails closed, but by accident rather than design, and the caller gets a
confusing PathEscapeError instead of "absolute path required". Recommend `assertWithinRoot`
reject a non-absolute candidate explicitly. Not worth a fix round; it is fail-closed today.

Holding T7 until T6's round-3 re-review verdicts — the skill forbids parallel implementation
subagents, and a round-4 implementer racing T7's commits would corrupt both review ranges.
T7-T12 then run back to back.
T6: fix round 3/5 (3 addressed, 0 open; commits e1eea49..627e5ba)
Re-review confirmed the restore mechanics are sound (guarded writes, never the literal
"undefined"; finally always runs), the guard test deletes BOTH vars so it exercises the real
AND-logic, the positive test asserts on the return value, and the ordering is intact — matching
my own independent trace.
T6: minor (deferred): the positive normalization test uses substring assertions
(`not.toContain('..')` + `toContain('allowed.ts')`) rather than full equality, so a bug leaving
`sub` in the result would pass — it is inside root and contains no `..`. Ceiling on test strength,
not a defect against the finding as worded.
T6: complete (commits 5985fcf..627e5ba, review clean after 3 rounds)

Batch T5+T6 closed. Dispatching T7.

T7: DONE_WITH_CONCERNS (commit 7e43af4, 53/53 suite, tsc clean). Pre-flight ruling applied —
same-offset test corrected to 'aXYb', and the implementer independently traced the implementation
to confirm my ruling before accepting it.

Implementer concern (VALID, and it found what I asked it to look for): the brief's ascending-order
and descending-order tests CANNOT discriminate a fully-missing sort. Both use equal-length
replacements, so front-to-back and back-to-front application yield identical output regardless of
input order. Verified empirically against a deliberately broken no-sort implementation.

That is the FOURTH non-discriminating test in this plan (T4 transitive-exclusion, T6 round-1
implicit traversal, T6 round-2 path.join normalization, now T7 sort order) — but the first caught
BEFORE review, because I made "would this test fail if the code were wrong in the way it claims to
guard?" an explicit dispatch instruction. The instruction works and is now standard for every
remaining dispatch.

Ruling: address before review, not after — the skill routes correctness/scope concerns ahead of
the review gate, and discriminating power on the one algorithm that silently corrupts source files
is close enough to correctness. Fix is test-only: length-changing replacements so the two orders
diverge ('AAAbcdE' correct vs 'AAAbEf' unsorted), same change set supplied in both orders asserting
the same result, plus a required red run with the sort removed as evidence. Also asked for an
inventory of which of the remaining nine tests genuinely discriminate.
Cost if wrong: none — implementation unchanged, tests strictly strengthened.
T7: pre-review remediation done (commit ca06882, test-only, splice.ts/types.ts confirmed unchanged
by empty git diff). RED proof captured: with the sort removed, 3/11 fail (ascending-order,
adjacent, same-offset); restored, 53/53 green.
Implementer produced a full 8-bugs x 11-tests discrimination matrix. Two residual observations,
both accepted as OBSERVATIONS not defects (skill routes these past the gate):
 - the descending-order test structurally cannot detect "no sort at all" for ANY data, because its
   input is already in the order the algorithm needs and a pass-through coincidentally succeeds. It
   does catch a wrong-DIRECTION sort, and paired with the ascending test it proves order-invariance,
   which is the property that actually matters. Not fixable, correctly characterised.
 - the `empty list` test does not discriminate removal of the early return, since the general path
   reduces to identity. Documents a contract; not load-bearing.
No implementation defect found. Task review dispatched over 627e5ba..ca06882 (2 commits).

═══ CHECKPOINT 2026-09-21 — operator reported context 73% of 1M ═══
Per the operator's context rule, contextPct >= 60 is a concrete pressure signal: checkpoint and
hand off rather than start a wave that cannot also be finished and reconciled.

State verified, not remembered: branch feat/spine-tasks-2-12, HEAD ca06882, tree clean,
53 tests passing across 7 files, tsc --noEmit exit 0.
T1-T6 complete and reviewed. T7 implemented; ITS TASK REVIEW WAS IN FLIGHT AND THE VERDICT IS LOST
— the resume must re-dispatch it and must not assume it passed.
T8-T12 not started. T13-T20 reserved for inline execution.

Resume prompt written to RESUME.md in this directory. It carries: exact state, the five
carry-forward rulings for the inline phase, the TS 7 substrate discovery, the four
non-discriminating-test lessons, and the environment gotchas (du undercounts, inline one-liners
blocked, implementers sweep uncommitted controller edits via git add -A).

T7 review LANDED before handoff: spec ❌ / quality CHANGES REQUESTED — 1 Critical, 1 Important,
1 Minor. The Critical is a genuine silent-corruption bug that 11 green tests did not catch, and it
was found because the dispatch said TRACE the overlap guard, do not read its test.

CRITICAL (src/core/splice.ts:29-36) — the overlap guard compares only ADJACENT pairs after sorting.
That is mathematically sufficient for pure interval overlap by transitivity, EXCEPT the zero-length
exemption breaks the transitive chain: a zero-length change sitting between two overlapping real
spans absorbs the check and both real spans slip through unflagged.
Traced counter-example against the committed algorithm, 20-char source:
  A={start:0,len:10,'AAAA'}  Z={start:5,len:0,'ZZZZ'}  B={start:6,len:3,'BBBB'}
  sorted desc [B,Z,A]; pair(B,Z) no overlap; pair(Z,A) would flag but Z.length===0 exempts it;
  A vs B (B nested inside A) never compared -> output "AAAABBBBjklmnopqrst", corrupted, no error.
Even 2 spans reproduce it: a zero-length insertion strictly INSIDE a real span's interior is
accepted and corrupts. Unguarded by all 11 tests — none uses 3+ changes and none places a
zero-length change in a real span's interior.
The round-2 report's conclusion "no implementation defect found" does NOT hold up. The
discrimination matrix was thorough on sort-order bugs and never probed the zero-length exemption.

Recommended fix (from the reviewer, and I concur): replace adjacent-pair comparison with a
running-max-end sweep. Sort ascending by start; track runningMaxEnd over REAL (non-zero-length)
spans only; for a real span flag if span.start < runningMaxEnd; for a zero-length span flag if
runningMaxEnd > span.start (strict, so boundary equality stays legal); update runningMaxEnd only
from real spans. Add a regression test with 3+ changes including a zero-length change nested
strictly inside a real span.

IMPORTANT (src/core/splice.ts:17) — span.length is never validated non-negative. A negative length
passes the bounds check trivially (start+length shrinks) and corrupts the splice: {start:5,len:-2}
on a 10-char source duplicates chars 3-4. TextChange is a cross-task contract that Task 11
constructs from upstream sources, so this is live. Fix: add `|| c.span.length < 0`.

MINOR (deferred) — no test exercises span.start < 0.

Reviewer also independently re-derived the round-2 RED run and confirmed it genuine (byte-identical
failure messages), confirmed the descending-test structural claim, and verified types.ts is
complete against the T8 and T11 briefs.

Ruling: do NOT start the fix round in this session. At operator-reported 73% context, a fix round
plus its scoped re-review is a wave I cannot also finish and reconcile. The finding is fully
documented with a traced counter-example and a concrete fix, so a fresh session can execute it
immediately at full budget. T7 status: implemented, reviewed, ONE CRITICAL OPEN.
Cost if wrong: none — the bug is documented, not shipped anywhere, and no later task builds on
splice yet.

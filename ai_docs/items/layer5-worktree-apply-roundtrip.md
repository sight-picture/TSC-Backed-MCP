# layer5-worktree-apply-roundtrip — apply round-trip tests in junctioned worktrees

**row:** `layer5-worktree-apply-roundtrip` · **pri:** `Low` · **size:** `S`

## Anchors

- `test/smoke/real-repos.test.ts`
- `ai_docs/design/2026-09-21-tsc-mcp-design.md`

## Acceptance

- [ ] A disposable worktree of TradeWise (or another gitignored-deps repo) is created, its `node_modules`/`.next`/`next-env.d.ts` junction-grafted from the primary checkout, `workspace_load` succeeds, and a `rename_preview` → `rename_apply` → `revert_last_apply` round-trip completes cleanly.
- [ ] The worktree is torn down after the test; the primary checkout is left untouched (`git status` identical, mirroring the layer-4 smoke test's proof).

## Evidence

- vetted ex-2026-09-21-tsc-mcp-spine §Out of scope (Layer-5 apply round-trips in junctioned worktrees), plan-closeout 2026-09-23 (source retired)
- HEAD `6618b86`: no junction/worktree test infrastructure — `junction` appears only in `test/paths.test.ts` (unrelated path-normalization coverage), confirmed by orchestrator grep of `test/`.

## Context

- Design doc `ai_docs/design/2026-09-21-tsc-mcp-design.md` (lines ~357-358, ~407) names the exact blocker: TradeWise's `frontend/node_modules`, `.next`, and `next-env.d.ts` are gitignored, so a fresh worktree has no resolvable `typescript` and needs a junction-graft fixture step before an apply round-trip can be exercised there. The spine plan (retired 2026-09-23; see git history) deferred this as "Layer-5 apply round-trips in junctioned worktrees."
- Confirmed absent at HEAD `6618b86` via `/plan-closeout` (2026-09-23): no junction/worktree test infrastructure exists (`junction` only appears in unrelated path-normalization tests).

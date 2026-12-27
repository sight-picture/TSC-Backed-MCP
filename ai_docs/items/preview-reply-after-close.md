# preview-reply-after-close — Reject late preview replies after workspace teardown

**row:** `preview-reply-after-close` · **pri:** `Medium` · **size:** `M` · **deps:** `full-validation-timeouts`

## Anchors

- `src/host/runtime.ts`
- `src/host/apply.ts`
- `test/runtime.test.ts`

## Acceptance

- [ ] Hold a completed preview reply, close its workspace, then deliver the reply. Return a workspace-specific failure without staging or restoring any state. Preserve other workspaces and normal preview success.

## Evidence

- L1, pre-existing, P2, I5. At 69c7d1b an in-flight renamePreview can receive a valid reply after teardown. src/host/runtime.ts:345–351 deletes its store. Lines 268–272 and 319–324 pass a missing store to src/host/apply.ts:55–56, where stage can throw a bare TypeError.
- Source interleaving. Confirm the failure with controlled response delivery before changing the host.

## Context

Found during preview-pin-sync-race review. This concerns the closed workspace error path. Keep closed state discarded.

## Notes

Draft PR https://github.com/sight-picture/TSC-Backed-MCP/pull/289 at b57b815bbf123e8350215f41610b42a9b2d2a5e8 contains reviewed4cb0cd1 plus docs-only merge with no planned-file delta. Code/test review complete, validation I4 BLOCKING. Scoped82pass1LRUtimeout; full2296pass16skip3timeouts. Base full2296pass16skip2different matrixtimeouts. Raw evidence and report in .worktrees/preview-reply-after-close.report.md and .worktrees/late-base.report.md. Root cause unknown, no timeout changes.

HostedCI run52075552172 succeeded at exact draftheadb57b815bbf123e8350215f41610b42a9b2d2a5e8. 76files passed perOS, Windows2299passed16skipped, Ubuntu/macOS2293passed22skipped. LocalI4 remains, independent fourarmdiagnostic was inconclusive. Operator one-headDirective7/I4/red-main exception requested and unanswered. No approval inferred; keep draft and unmerged.

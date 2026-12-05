# ADR 0001 — TypeScript 7 support

**Status** Accepted

## Context

The server uses each workspace's installed TypeScript. The current LanguageService backend accepts `>=5.6.0 <7.0.0` and refuses TypeScript 7. TypeScript 7's native compiler lacks the JavaScript LanguageService API used by that backend.

## Decision

Add a second backend that drives the workspace's own `tsc --lsp`. Keep the classic LanguageService backend for supported TypeScript 5.6–6.x workspaces. This preserves the workspace's compiler choice and avoids making support depend on a future upstream JavaScript API.

We considered keeping TypeScript 7 unsupported indefinitely and waiting for an upstream API. Continued refusal would leave native-compiler workspaces without semantic tools. Waiting would make delivery depend on an upstream decision. The LSP approach provides navigation, diagnostics and rename capabilities, with some tool gaps and additional work to align project loading and tool behavior. The existing guarded apply and undo pipeline remains the seam for rename edits.

## Public compatibility

Update the public support claim when production dispatch ships, end-to-end evidence covers the specific TypeScript 7 version range being advertised, and the release documentation identifies known tool gaps. Loading this repository's own root workspace is one required dispatch proof. `ts7-matrix-tree` expands version coverage, and `ts7-unstable-gaps` tracks capabilities missing from the initial backend.

Dormant transport validation, including the approved internal 7.1.1-rc test, supplies implementation evidence only. Stable version claims require end-to-end evidence for the stable versions advertised.

See the [TypeScript 7 backend spike](../../ai_docs/design/2026-09-24-ts7-lsp-spike.md#typescript-7-support-decision) for the probes and implementation constraints.

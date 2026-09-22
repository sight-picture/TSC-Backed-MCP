# Changelog

## [Unreleased]

### Fixed

- Fixed: undo records now persist to a session scratchpad outside the repo and survive a server restart, with the sequence counter itself restored so a fresh store never reissues one already handed out.
- Fixed: `FileWriter` writes are now atomic (temp file + rename), so a failed write can no longer truncate the target file.

### Changed

- **BREAKING:** `find_references`/`rename_preview` now search every sibling project whose program can see the queried file, not just its owner; `find_references` reports `projects` (was `project`).

### Maintenance

- docs: scaffold ai_docs/README, architecture, runtime, workflow and .ai-doc-audit.md; flag stale Task 5/7/10/11 plan snippets against the 2026-09-21 Amendments

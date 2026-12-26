# ADR 0008 — Preserve graph addresses through linked roots

**Status** Accepted for the next minor release.

## Context

When `link` points to `real`, a workspace loaded from `link/tsconfig.json` can contain both `link/a.ts` and `real/a.ts`. TypeScript can give each source its own self-import. The same distinction applies to config references. Shortening both paths to `a.ts` merges source groups and sends a client selecting the second address back to the first. A third spelling can also be an exact import-only Program member even when several configured roots point to the same file.

## Decision

Use the cycle tool's address rule for `project_graph` and `module_dependencies`. Preserve each compiler and config identity under the server's normalized path comparison. Use a slash-separated path relative to the loaded root when resolving it reproduces that identity. This includes `../real/a.ts`. Use the normalized absolute path when a relative path cannot round-trip, such as across drives. Physical containment determines which paths enter `external`.

Apply the same rule to project lists, references, failure and coverage entries, source groups, targets and ambient declaration locations. Shortening by real path would lose identities even if source grouping alone were corrected.

For module and cycle reads, check the first owner of an exact configured spelling or the distinct first owners of its physical matches in installed order. Include owners outside the project filter. A failed owner takes precedence over alias ambiguity. With multiple configured spellings, require exact membership in a selected Program. Each selected Program then resolves the source independently, using its exact key or a unique physical alias. Reject ambiguous aliases.

## Consequences

Graph keys can be longer and multiple entries can refer to one physical file. Counts and caps still apply to sites, rows or whole cycle groups. `project_graph` still selects configured first owners only. Ordinary navigation and edit paths retain their existing shortening rules.

## Migration

Discard cached graph keys and request fresh results. Preserve the returned spelling, including leading `..` or an absolute path. Use `external` to identify paths outside the workspace.

On an unchanged graph with the same options, select a config by `project`. To revisit a module site, send its `project` and the source key in `files`. For a cycle, send its `project` and member `files`. A partial response can include a source whose owner failed. Explicit selection then raises the owner's error, such as `InvalidTsconfig` or `SourceUnreadable`.

# junction-root-lib-hit-not-readdressable — Let lib hits under a junction root be addressed again

**row:** `junction-root-lib-hit-not-readdressable` · **pri:** `Low` · **size:** `M` · **verified:** `fc5f8cd8e007abfa24db7e06fd1d05095f2590cd`

## Anchors

- `src/compiler/project.ts`

## Acceptance

- [ ] A relative path returned for a library hit under a junction or symlink root can be passed back to a position tool.

## Evidence

- Pre-existing, I5, P2, L2. The path resolves to the link spelling while the program holds the realpath spelling (lexical pathKey in ownership and projectsSeeing), so the next call gets NoOwner. Reproduced on HEAD by the planner as FileNotFound on the garbled key; the NoOwner form follows once locate-relativizer-followups lands.

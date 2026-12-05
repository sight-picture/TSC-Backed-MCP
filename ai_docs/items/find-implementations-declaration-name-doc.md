# find-implementations-declaration-name-doc — Align the implementation search design

**row:** `find-implementations-declaration-name-doc` · **pri:** `Low` · **size:** `S` · **verified:** `6ba15e4f4cb4bb39fc70d46dfe3228108a2584ca`

## Anchors

- `ai_docs/design/2026-09-23-s1-read-surface-design.md:92`

## Acceptance

- [ ] Describe the declaration-name span filter and quoted and numeric member-name support in the design.
- [ ] Separate predicate support for computed declaration names from locations the workspace compiler actually reports.

## Evidence

- Pre-existing, L0, P2, I5. A reader expects identifier-shaped names only, while the implementation retains declaration-name spans for more cases.
- `src/worker/handlers/navigation.ts:85-112` implements the predicate. Existing navigation tests pin quoted and numeric results.

# readme-over-private-warn-budget — root README.md over the private-repo warn token budget

**row:** `readme-over-private-warn-budget` · **pri:** `Low` · **size:** `S`

## Anchors

- `README.md`

## Acceptance

- [ ] A decision is made: either (a) trim `README.md` to a pointer (design/tool-table/safety-properties content moves to `ai_docs/` or a new `docs/`), or (b) the private-repo 600-token warn budget is explicitly accepted as not applying to this repo (recorded in `.ai-doc-audit.md` as a documented exception) since it currently serves as the only human-facing landing page (no `docs/` exists yet)
- [ ] `.ai-doc-audit.md` Known Gaps entry for this is resolved either way

## Evidence

- `README.md` is ~1000+ tokens against the doc-audit STANDARD.md Size Matrix's private-repo README budget (600 warn / 1200 hard). Still under the hard cap. The budget assumes "pointer-only; directs to docs/ and ai_docs/" — this repo has no `docs/` yet, so the README currently carries the full tool table + safety properties + install instructions itself. Flagged by `/doc-audit refresh` on 2026-09-23; carried forward from the 2026-09-22 initial pass without a decision. Not auto-fixed — trimming a maintained README is a content/structure call, not a mechanical correction.

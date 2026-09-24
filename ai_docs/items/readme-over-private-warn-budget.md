# readme-over-private-warn-budget — root README.md over the private-repo warn token budget

**row:** `readme-over-private-warn-budget` · **pri:** `Low` · **size:** `S`

## Anchors

- `README.md`

## Acceptance

- [ ] A decision is made: either (a) trim `README.md` to a pointer (design/tool-table/safety-properties content moves to `ai_docs/` or a new `docs/`), or (b) the private-repo 600-token warn budget is explicitly accepted as not applying to this repo (recorded in `.ai-doc-audit.md` as a documented exception) since it currently serves as the only human-facing landing page (no `docs/` exists yet)
- [ ] `.ai-doc-audit.md` Known Gaps entry for this is resolved either way

## Evidence

- `README.md` is ~1131 tokens (5613 bytes x 0.2015, the doc-audit ratio; re-measured 2026-09-23 after S1 grew the tool table to 24 tools and it was trimmed back from 6394 bytes) against the doc-audit STANDARD.md Size Matrix's private-repo README budget (600 warn / 1200 hard). Under the hard cap with ~70 tokens of headroom, so each further tool added to the table needs an equal trim or the offload decision below. The budget assumes "pointer-only; directs to docs/ and ai_docs/" — this repo has no `docs/` yet, so the README carries the full tool table + safety properties + install instructions itself. Flagged by `/doc-audit refresh` on 2026-09-23; carried forward from the 2026-09-22 initial pass without a decision. Not auto-fixed — trimming a maintained README is a content/structure call, not a mechanical correction.


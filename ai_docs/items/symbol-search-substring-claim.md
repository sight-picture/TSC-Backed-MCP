# symbol-search-substring-claim — Correct symbol_search matching claim

**row:** `symbol-search-substring-claim` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/tools/symbol-search.ts`
- `ai_docs/design/2026-09-23-s1-read-surface-design.md`

## Acceptance

- [ ] The tool description and the design table describe word-start substring matching; no tools/list size increase.

## Evidence

- `symbol_search {query:"rived"}` → 0; `{query:"e", kinds:["class"]}` → 0 though Derived/Generic/Deep exist (raw/battery*.txt); TS navigateTo patternMatcher only accepts substring matches at word spans — see `ai_docs/audits/20260924-0812/report.md`

## Notes

- 2026-09-28: `ts7-read-tools` serves `symbol_search` from `workspace/symbol` on TypeScript 7 and leaves this description byte-identical (`tools/list` measured 21546 of 21548 B), so the two rows share no file. The matching claim this row writes must hold on both backends. The parity test in `ts7-read-tools` runs this row's `rived` probe, and `e` with `kinds: ['class']`, on both.

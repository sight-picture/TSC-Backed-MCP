# test-timeouts-under-concurrent-suites — Three tests exceed their time limit when suites run side by side

**row:** `test-timeouts-under-concurrent-suites` · **pri:** `Medium` · **size:** `S` · **verified:** `dd4c8e9aab94e68e17bd61f5d84e0539855c8ea9`

## Anchors

- `test/lru-eviction.test.ts`
- `test/mcp-e2e.test.ts`
- `test/library-reads.test.ts`

## Acceptance

- [ ] The time in each of the three tests is attributed from measurement, unloaded and loaded.
- [ ] Fixed at the cause; no limit is raised unless the limit itself is shown to be wrong.
- [ ] 12 full-suite runs, three checkouts at a time, have no test timeout.

## Evidence

2026-12-25, base 2e6d392, 12 full-suite runs, three checkouts concurrently (the host admits 4 validation jobs): 4 runs failed, all on timeouts.

| Test | Time / limit | Runs failed |
|---|---|---|
| lru-eviction: retainEdits keeps only the named editIds and rejects a non-array | 33.4 s, 33.5 s / 30 s | 2 |
| mcp-e2e: pure stdin EOF exits host and workers within five seconds (loaded=true) | 22.9 s, 23.0 s / 20 s | 2 |
| library-reads: excludes the queried type from subtypes across program spellings at a usage site | 30.7 s, 34.6 s / 30 s | 2 |

## Context

Reach L1 (busy shared host); origin pre-existing (failed on the unchanged base); impact P2: a red gate that blocks landing when checked locally. Cause not yet established.

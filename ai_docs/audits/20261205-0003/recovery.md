# Audit recovery — 20261205-0003

<!-- purpose: Superseding interpretation and provenance limits for the unchanged historical audit archive. -->

## Status and use

| Field | Value |
|---|---|
| Recovery review | 2026-12-10; source HEAD 7283edc; installed locked SDK 1.32.2 inspected |
| Authority | This appendix supersedes conflicting interpretations in the original narrative files; raw captures and harness text remain historical evidence. |
| Archive | 30 original files preserved byte-for-byte. No historical harness was executed during recovery. Harness .mjs.txt files are inert evidence, not supported scripts or CI inputs. |
| Verification | Source/dependency inspection, archive SHA256 comparison and JSON parsing; no runtime replay or fresh protocol-conformance verdict. |
| Provenance | [_surfaces.md](_surfaces.md) claims audited HEAD feff2bc8f384e8f47efe46b01ca7a9828cd4635a; original item metadata claimed verified SHA 7e2fcfd984c1ca950e42c757f3e52c1f7d725573. Captures embed neither a commit nor a build hash. Preserve both as historical claims. |
| Build claim | The original clean-tree / byte-identical dist assertion has no recovered build log or hash evidence. It is not reverified here. |
| Current dependency | The claimed audit used SDK 1.30.0; current lock and inspected install use 1.32.2. Relevant application files are unchanged from the claimed audit pin, but that alone does not prove identical runtime behavior. |

## Recovered findings

| Item | Reach / origin / severity / routing | Trigger → harm; evidence |
|---|---|---|
| mcp-cancel-ignored | L1 / pre-existing / P2 / I5 | Cancelling a compiler read does not reach application work, which can keep consuming worker time. src/host/server.ts:96 ignores handler extra.signal; runtime/supervisor/worker entry have no cancellation plumbing. [c7b.json](raw/c7b.json) cancelTrials records follow-up status latency; [08](08_mcp_bpa.md) BP-T-16 is the historical verdict. |
| mcp-stdin-eof-exit | L0 / pre-existing / P2 / I5 | Closing client stdin with a loaded workspace can leave host and worker alive. src/host/server.ts:116-125 installs signal handlers only. [c7b.json](raw/c7b.json) withWorkspace records both alive after 15 seconds; noWorkspace records exit in 13 ms. [08](08_mcp_bpa.md) BP-X-03. |
| mcp-protocol-error-shapes | L3 / pre-existing / P2 / I6; retained under explicit user recovery authorization | Unknown tools and malformed call envelopes receive misleading failure classification. src/host/server.ts:99 returns isError for unknown tools. [c7.json](raw/c7.json) callUnknown / callNoName / callArgsString records isError and -32603 issue arrays. [08](08_mcp_bpa.md) BP-T-07/BP-A-05. |

SDK 1.32.2 source confirms the same mechanisms: dist/esm/server/stdio.js:37-38 attaches data/error handlers without stdin-end handling; dist/esm/shared/protocol.js:914-918 parses the request before the application callback, :426 maps untyped errors to InternalError, and :397/:418 suppress responses after abort. This is source evidence, not a new runtime test.

## Corrections and unavailable evidence

| Original location / claim | Superseding interpretation |
|---|---|
| Original items reference report.md; 08 claims _bpa_gate.json is fresh | Neither artifact was recovered. Use the raw captures and 08 rule identifiers above. No fresh rubric gate is established. |
| 07/08 current protocol revision, stable SDK and npm latest claims | Historical author assertions; not revalidated during recovery. Do not use as current release guidance or as an approved SDK-migration design. |
| 08 BP-P-11 negotiates 2025-11-25 only | [c7.json](raw/c7.json) init_2025-03-26 returns 2025-03-26. The capture supports legacy negotiation and fallback from the requested 2026 revision, not one exclusive supported revision. |
| 08 invalidSchemas / noArg / outSchemas / xmcp / unique fields attributed to c7.json | These summary fields are in [c7.txt](raw/c7.txt). c7.json stores schemaCheck records and toolNamesUnique. |
| 08 BP-T-16 cancelled work ran to completion / timing proves worker blockage | cancelTrials has one trial per condition: status 4275 ms after cancel versus 2858 ms uncancelled. It does not measure CPU or completion and establishes no bound. Missing application cancellation is supported independently by source. |
| Original cancellation item calls worker work synchronous and suggests an IPC cancellation seam | Individual compiler calls are synchronous; src/worker/entry.ts:19-21, handlers/diagnostics.ts:59 and context.ts:422 already yield between files. Decide bounded cancellation and write-atomicity behavior before implementation; no IPC-only design is approved here. |
| [c7d.txt](raw/c7d.txt) follow-up | Failed harness: TypeError at [c7d.mjs.txt](harness/c7d.mjs.txt):14 dereferences an undefined result. It proves no follow-up diagnostics/confinement result; c7d.json was not recovered. Successful observed confinement checks are in [c7c.txt](raw/c7c.txt), not a universal security guarantee. |
| [battery2.txt](raw/battery2.txt) initial TS7 load | Failed TypeScript resolution, not version refusal. [c7c.txt](raw/c7c.txt) contains the actual 7.0.2 range refusal. |
| Harness save calls for readonly.json / bigperf.json | Those outputs were not recovered. Do not infer their contents from the harness. |
| B / bytes figures in inventory and timing reports | [rpc.mjs.txt](harness/rpc.mjs.txt) and [inventory.mjs.txt](harness/inventory.mjs.txt) count JavaScript string.length, not UTF-8 bytes. Treat values as reported character counts. |
| Big workspace 553 TS files / 583 files | Harness comment and narrative differ in count/description; no complete bigperf capture establishes the count. Retain as attributed historical figures, not a current benchmark requirement. |
| Broad pass / no leak / no other overpromise / confinement statements | Apply only to observed samples. Finite probes do not establish complete security, output-size or correctness guarantees. |
| Historical open-row references, including mcp-sdk-v2-modern-era | Historical labels are not current dependency declarations; the latter is absent from the recovered/current backlog and is removed from the active item's suggested plan. |

## Content review

| Check | Result and limit |
|---|---|
| Credential-format scan | All 30 files scanned for private-key delimiters and common GitHub, AWS, OpenAI and Anthropic token formats; zero matches. This is not a guarantee covering every secret format. |
| Fixtures | Secret-named fixture text and random audit canary are synthetic non-secrets. |
| Private-project content | Timing harness/capture retain a private project's name, paths and symbol names; no full private frontend output dump was recovered. |
| Historical harness defects | c7d undefined-result failure, unused inflightId and ad-hoc process cleanup remain archived limitations. No executable remediation or new framework is introduced. |

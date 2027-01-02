# Evidence Delivery & Intelligent Recall verification

## Scope and provenance

The branch starts from `6cedd383bd5ad0df60879da0fb7e85a7d6f0948c` on `main`, after PR #90. The note-search and note-answer branches are represented on that line. Sprint 003G PR #78 was closed at `886eded4901f8d2da33317289b5b864f3968f88b` with independent holdout misses. The unmerged memory-completion branch contains separate evidence-first experiments and has a different integration base. This work uses the current note writer, structured output and citation verifier. [Main](https://github.com/nrsandoval1231-oss/monolith-2.0/commit/6cedd383bd5ad0df60879da0fb7e85a7d6f0948c) · [003G PR](https://github.com/nrsandoval1231-oss/monolith-2.0/pull/78)

The dataset is public LongMemEval-S cleaned, all 500 questions and 470 answerable cases. Revision `98d7416c24c778c2fee6e6f3006e7a073259d48f`, SHA-256 `d6f21ea9d60a0d56f34a05b609c79c88a451d2ae03597821ea3d5a9678c3a442`. PostgreSQL ran in a disposable local Docker container with pgvector and synthetic owners. There were no paid model calls, production connections or sealed evaluations. The [harness instructions](../../longmemeval/README.md) describe the split between generation and judgments, the private run artifacts and the local inference command. [Official dataset](https://huggingface.co/datasets/xiaowu0162/longmemeval-cleaned/tree/98d7416c24c778c2fee6e6f3006e7a073259d48f)

## Where the evidence was lost

1. The historical path ranks current notes with `NoteSearch`, reads candidates for the public top ten, and chooses a ≤500-code-point one- or two-sentence excerpt. Ranking a conversation says little about whether the excerpt contains the annotated turn. A long assistant turn could not fit even when matched.
2. The current application writer ranks the question, imagined notes and names or IDs in linked notes. Gathering sees its own clipped previews (160/240 code points). Those previews affect priority for the writer. The baseline writer then formats and budgets the entire pool, usually under a 19,000-character first-pass limit. It can reduce a long note to question-matching sentences, reduce it again to its best sentence, or omit it. Compact rendering also joins sentences with spaces, so an original multiline turn may cease to be intact despite retaining its words. Internal lists of shortened and omitted notes were absent from the actual writer payload.
3. B keeps the short UI excerpt path and sends a distinct writer record. It uses a wider pool, balanced exchange or paragraph packing, visible gaps and explicit omission accounting at the actual serialization boundary. Dates, speaker prefixes and eligible source whitespace remain in the record. C changes the reading instructions on that record. D adds the existing bridge retrieval before the same writer and verifier. Public conversation and annotated-message metrics are reported separately from answer quality.

## Historical reference

The December 30 screening supplied by the owner reported 374/500 correct, 29/30 abstentions, 410/470 with every relevant conversation, 342/470 with all annotated messages represented and 49/470 delivered intact. Category results were knowledge updates 70/72, user recall 60/64, preferences 25/30, temporal reasoning 95/127, assistant recall 38/56 and multi-session reasoning 57/121. Its reader version, prompts and original note-seeding recipe were unavailable. The deterministic historical row reproduces the current public top-ten `NoteSearch.search` method on a documented import representation and is reported separately from the screening and application A.

## Full deterministic matrix

All 2,500 question/configuration pairs were executed and verified at `70986b0196ad9607b9e8c047fd8ddca37fbaa6e7`. Four disjoint PostgreSQL runs used the same executable manifest and grading protocol. Merge checked the raw result hashes and each case coordinate. The private Cloud result bundle has SHA-256 `bd1ab39201c3b46f3996b89e8b94c9bb92a9034307e7d9fd59862ac36e515b5d`. The aggregate includes breakdowns by question type, resource measurements, and input and result digests. [Full deterministic receipt](deterministic-full.json)

| Condition | All required turns ranked | Every required conversation delivered | All required turns represented | All required turns intact | p95 input bytes | p95 local latency |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Historical top-ten lexical search | 461/470 | 429/470 | 242/470 | 25/470 | 2,589 | 1.99 s |
| A · unchanged note-answer path | 469/470 | 465/470 | 361/470 | 12/470 | 19,049 | 4.20 s |
| B · evidence delivery | 469/470 | 422/470 | 341/470 | 341/470 | 43,173 | 3.68 s |
| C · B with intelligent reading | 469/470 | 422/470 | 341/470 | 341/470 | 43,173 | 3.57 s |
| D · C with multi-hop | 469/470 | 422/470 | 341/470 | 341/470 | 43,173 | 3.80 s |

A to B gained 329 cases with all required messages intact and lost 43 cases with every required conversation represented. In B, 1/470 missed required evidence during ranking and 128/470 ranked all required messages but delivered some incompletely. The remaining 341 await a real answer judgment. A had 457 cases in the delivery-failure bucket. The wider candidate pool matched A for complete ranked evidence under this setting. Complete exchanges and exact whitespace produced the material gain. Giving them room displaced some small contributions from other conversations. The aggregate points to prioritization and the evidence budget as the main limitations.

The deterministic stub ran the application writer and citation verifier. C's reading instructions and D's model-driven bridge planning therefore have PENDING quality and cost effects. D exercised deterministic query decomposition. Each B/C/D condition returned 522/522 exact source quotes and zero invalid structured citation references. Unsupported factual claims, per-model tokens, abstention quality and accuracy remain PENDING. Latency reflects concurrent local shards and excludes live inference. Each worker used PostgreSQL 17.12 with pgvector 1.0.0 and took 19–20 minutes. Peak sampled Node RSS was about 1.52 GiB per worker and each database reached about 20 MiB.

One budget-neutral experiment weighted query stems by their rarity across candidate exchanges. On the same 63 pinned question ordinals, it moved complete evidence from 38/58 to 44/58, with eight gains and two regressions. Conversation coverage moved from 52/58 to 54/58. It still fell below the target proportion in that sample and the variant was left out. The matched receipt preserves the patch digest, raw result hashes and writer byte counts. [Packing experiment](packing-experiment.json)

## Final source-boundary check

The full matrix detected three silent clips per B/C/D configuration, each from whitespace beyond the last citation sentence of a budget-selected source. At `d037b491e7876ba3834a5eacd1e13453c50d5d20` the serializer preserves source boundary whitespace separately from citation spans. The harness selected all 29 applicable corpus cases using only stored source shape and added four whitespace-free controls. The final scope ran 99 case/configuration pairs. All 99 citations were exact, all 12 control writer hashes matched the full run, and all B/C/D cases in scope recorded zero unreported clips or omissions. Scoped annotated coverage stayed identical before and after the fix. The full matrix belongs to the earlier commit. [Scoped receipt](source-boundary.json)

## Independent review

Astra independently reproduced three earlier integrity bugs and the multiline-title attribution issue, and verified their corrections at `70986b0196ad9607b9e8c047fd8ddca37fbaa6e7`. It then reviewed the whitespace fix at `d037b491e7876ba3834a5eacd1e13453c50d5d20` and replayed two affected cases against separate storage. It reported no new code blockers. [Independent receipt](independent-review.md)

## Repository verification

The final implementation and harness commit verified by `npm run verify` was `d037b491e7876ba3834a5eacd1e13453c50d5d20`. Typechecking passed, all 871 tests in 79 files passed, and the production web build succeeded. The command used a fresh disposable test database with PostgreSQL 17 client tools and `age` available. Verification log SHA-256 `1ecc518a39fcc3056d99644ec794eb610ecc76df3595789ffdc61b2a57f29d95`.

| Command or check | Outcome |
| --- | --- |
| `npm run test:retrieval` | Passed the persisted synthetic hybrid retrieval suite. |
| `npm run test:intelligence:acceptance` | Passed authenticated HTTP capture, processing, scoped recall, deletion, reprocessing, export and PostgreSQL restart on isolated storage. |
| `npm run test:pilot:acceptance` | Passed the synthetic journey with real processing disabled. |
| `npm run test:restart`, `npm run test:restore-drill` | Passed API recovery after a database restart and all 39 restore checks. |
| `npm run test:browser` | Initial 118/122. A clean database rerun passed all 14 targeted checks, covering the four initial failures and six note-answer checks across desktop and mobile. The eight matching baseline diagnostics also passed on `main`. |
| `npm run test:browser:intelligence` | Initial 18/24. A fresh database rerun passed 6/8 with two remaining mobile failures during synthetic capture setup or cleanup. A quiet rerun on another fresh database passed both. |
| `npm run test:browser:canonical`, `npm run test:browser:csp` | Passed 6/6 and 1/1 respectively. |
| `npm run test:browser:pilot` | Passed 8/8 in a quiet rerun on fresh storage. Earlier runs overlapped benchmark workers and had failures in Explore fixtures. |
| `npm run format:check` | Seven pre-existing formatting warnings in files outside the PR. Changed TypeScript and package files passed focused formatting checks. |

## Acceptance verdict

**HOLD.** The full run missed the Stage 1 targets of 400/470 completely delivered cases and 433/470 with every relevant conversation. The final whitespace diagnostic preserves the preceding coverage numbers in scope. The three experimental switches default off and the PR remains in draft.

| Gate | Required | Evidence and status |
| --- | --- | --- |
| Stage 1 overall accuracy | ≥405/500 | PENDING |
| Stage 1 fully intact messages | ≥400/470 | HOLD · 341/470 in the full matrix |
| Stage 1 all relevant conversations | ≥433/470 | HOLD · 422/470 in the full matrix |
| Stage 1 assistant recall | ≥50/56 | PENDING |
| Stage 1 knowledge updates | ≥69/72 | PENDING |
| Stage 1 abstention | ≥28/30 | PENDING |
| Stage 1 no silent evidence loss | 0 | 3 clips in full B, repaired at source. 0 on the final scoped rerun. Full rerun at the final SHA PENDING. |
| Stage 2 overall and complete-evidence accuracy | ≥425/500 and ≥92% | PENDING |
| Stage 2 multi-session and temporal reasoning | ≥85/121 and ≥105/127 | PENDING |
| Stage 2 updates and abstention | ≥69/72 and ≥28/30 | PENDING |
| Stage 2 source integrity, privacy and regression gates | No material regression | Independent integrity checks passed within the reviewed scope. Model-supported attribution and unsupported-claim rates remain PENDING. |

Configure the fixed local reader and judge described in the [harness instructions](../../longmemeval/README.md). The remaining inference matrix runs with:

```sh
npm run test:longmemeval -- --download --mode inference --configs A,B,C,D --output .tmp/longmemeval/local-inference
```

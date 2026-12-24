# Monolith memory architecture recovery evidence

The tested application baseline is `f5a0e2d19d238480996eb90bbf8f8a8a73257afa`. The source replays also used merged main `813548470c1380e0f94cf2fb3bd869617e3493a9` and draft PR #78 `886eded4901f8d2da33317289b5b864f3968f88b`. All runs use synthetic notes and disposable infrastructure. Development results do not count toward the sealed recall gates.

| Public source benchmark | Main | PR #78 |
| --- | ---: | ---: |
| Unchanged 100-note fixture, exact source sets | 19/24 | 24/24 |
| Unchanged 100-note fixture, required sources | 25/28 | 28/28 |
| Corrected fixture, exact source sets | 25/26 | 25/26 |
| Corrected fixture, required sources | 31/34 | 31/34 |

The main corrected replay used PR #78's documented disposable database launcher because Docker was unavailable. Main's source and fixture remained unchanged. The historical public runner and embedder hashes match byte-for-byte Windows CRLF materializations of the Git source blobs.

| Public 40-note validation, static answer scoring | Core | Strict |
| --- | ---: | ---: |
| PR #78 prior public application baseline | 7/24 | 6/24 |
| Sprint 004 prior MiniLM plus local 8B synthesis and review | 17/24 | 10/24 |
| Astra direct reasoning over all 40 original notes | 24/24 | 21/24 |

The Sprint 004 synthesis arm released two unsupported assertions. The independently scored frontier answers had no unsupported or stale domain claims. All 44 quotes matched exact source text. One quote omitted context necessary for the full claim it accompanied. The 21/24 score covers required answer details. Complete required note sets were 23/24. The frontier arm does not establish API latency, cost, incremental indexing, or typed relationship coverage. [Sprint 004 comparison](../../../../docs/sprint-004/engineering-report.md) · [Frontier predictions](frontier-full-context.jsonl) · [Independent grading](frontier-full-context-judgments.json)

An independent audit recomputed the published 6/24 to 10/24 counts and confirmed both unsupported negatives. Its literal all-clauses rubric gives 7/24 on the same dense synthesis output, or 8/24 if committee attribution in one case is considered ancillary. The historical counts remain labeled as originally adjudicated. [Historical public audit](historical-public-review.json)

A second [independently authored development set](../../../recall-benchmark/architecture-recovery-development) includes 70 original notes and 35 queries. The frontier evidence-first arm used the whole corpus and received no answer key. Independent scoring found 35/35 useful core answers, 29/35 strict under the authored key, and 58/58 exact supporting quotes. It recovered 51/69 required source occurrences and all required sources for 19/35 questions. A separate adjudication gave 30/35 strict because one expected answer asserted a negative beyond what the note established. Retain 29/35 as the contract score. [Predictions](frontier-evidence-first.jsonl) · [Independent grading](frontier-grading.json)

| Independent 70-note development | Strict | Complete required source sets | Exact quotations |
| --- | ---: | ---: | ---: |
| Existing application pipeline with pinned offline extraction and MiniLM | 12/35 | 8/35 | 34/34 |
| Astra evidence-first, all original notes | 29/35 | 19/35 | 58/58 |
| Astra evidence-first, original-note hybrid top ten | 29/35 | 18/35 | 60/60 |
| Astra evidence-first plus independent revision, all original notes | 32/35 | 25/35 | 75/75 |

The top-ten frontier arm had 34/35 useful core answers, zero unsupported or stale claims, and 17/35 with both strict answer content and every required source cited. It withheld the corrected format when the relevant note fell outside the shortlist. The independently revised frontier arm had no unsupported, stale or conflated-identity claims and 23/35 with both strict content and all required sources. It still missed three required details or dispositions. These frontier configurations were executed as agent experiments on public synthetic text. No application provider endpoint was exercised. [Hybrid frontier predictions](frontier-hybrid10.jsonl) · [Hybrid grading](frontier-hybrid10-grading.json) · [Revised frontier predictions](frontier-verified.jsonl) · [Revised frontier grading](frontier-verified-grading.json)

In the existing application pipeline, 69/69 required source occurrences appeared among ranked candidates, 29/69 survived the support filter and 27/69 were cited. It returned 15 generic citation-free abstentions even though keyword results contained at least one required note for every question. [Existing pipeline replay receipt](existing-engine-independent-receipt.json) · [Independent grading](existing-engine-independent-grading.json)

The original-note retrieval experiment on those 70 notes achieved 28/35 complete sets at five notes, 34/35 at ten and 35/35 at twenty with hybrid retrieval. Expanding subqueries using exact notes' named entities improved complete sets to 31/35 at five and declined to 33/35 at ten, with 35/35 at twenty. Diversification reduced complete sets to 25/35 at five. These are source-recovery results only. [Retrieval comparison](independent-retrieval-aggregate.json)

| Retrieval at five unique notes | Public development required source recall | Public validation required source recall |
| --- | ---: | ---: |
| PostgreSQL lexical | 91.7% | 96.5% |
| MiniLM dense | 100% | 97.9% |
| Reciprocal rank fusion | 97.2% | 97.9% |
| Cross-encoder reranking | 91.7% | 97.9% |

The cross-encoder improved mean reciprocal rank on validation from .896 for dense alone to .931, with a 506 ms p95 for the reranking stage. The development production-pipeline trace lost required sources first at ranked admission for 2/18 questions and the support filter for 9/18. The validation trace lost required sources first in the shortlist for 1/24, ranked admission for 1/24, the support filter for 12/24, and final evidence selection for 4/24. That trace evaluates source recovery independently from whether the generated answer is supported. [Development trace summary](recovery-stage-dev.json) · [Validation trace summary](recovery-stage-validation.json) · [Commands](../../../recall-benchmark/SPRINT-004.md)

The full-context local comparison bypassed the legacy filter. On 24 questions the 8B direct arm recovered 37/40 required source occurrences and produced 49/49 valid spans but scored 3/24 strict with four wrong or unsupported claim cases. The 8B evidence-first arm recovered 23/40 sources and produced 54/54 valid spans but scored 4/24 strict with three wrong or unsupported claim cases and one retained execution failure. Local per-answer p95 was 25.13 seconds for direct and 31.91 seconds for evidence-first. A stronger 20B direct arm had 24/30 exact spans and 10/24 complete source sets at 14.72 seconds p95, with a 48.43-second cold request. Copying exact quotes and deciding claim support remain separate problems. [8B validation result](qwen8b-validation.json) · [Independent grading](qwen8b-validation-grading.json) · [20B validation result](gpt-oss-validation.json)

On the 70-note development set, the indexed 20B arm selected immutable sentence offsets from the same hybrid top-twenty inputs as the direct arm. It improved exact quotes from 34/49 to 56/56, required source coverage from 33/69 to 44/69, and complete source sets from 11/35 to 15/35. Its p95 was 15.54 seconds, versus 13.25 seconds for direct. The indexed arm had no runtime errors and tagged all 41 claims with an exact source link. Four mappings lacked full support. Both models made the same unsupported universal claim that nobody could approve a change when the source only prohibited one person. The independently graded joint strict scores were 12/35 for direct and 10/35 for indexed. [Direct output](gpt-oss-hybrid20-direct.json) · [Indexed output](gpt-oss-hybrid20-indexed.json) · [Paired independent grading](gpt-oss-hybrid20-grading.json)

The indexed 20B comparison on the original 24 questions had 41/41 exact spans, 13/24 complete source sets, 2/24 strict answer content and three unsupported claims. Its p95 was 12.59 seconds. The direct 20B arm had 10/24 strict answer content, four fully citation-supported strict responses and three unsupported-negative cases. Exact-span recovery and stronger generation have yet to improve the entire response reliably. [Indexed output](gpt-oss-validation-indexed.json) · [Indexed grading](gpt-oss-validation-indexed-grading.json) · [Direct grading](gpt-oss-validation-grading.json)

The indexed 35-question output was executed from `fec9a9f`. Its initial runner hashed the script at report write, and the file was edited during that run, so that receipt's runner checksum identifies the later file. The raw response and input digests are preserved. The runner now snapshots its own hash at startup, and the indexed 24-question run used the repaired receipt path.

The exact baseline passed Linux `npm run verify` with 625/625 tests in 77 files, typecheck and three builds. The offline extraction test suite passed 3/3. Canonical Chromium tests passed 6/6 across desktop and Pixel 7 emulation. A separate password-authenticated disposable PostgreSQL 17.12 cluster passed the real HTTP capture, processing, recall, deletion, owner isolation and restart acceptance. Its temporary launcher substituted `pg_ctl` for the unavailable Docker restart only. The unmodified encrypted backup/restore drill passed 40/40, including deletion reconciliation and idempotence.

The integrated benchmark changes at `361a15bd18c081c47695d383e2ce69c28c55ff63` reran Linux `npm run verify` with 625/625 tests, typecheck and all three builds, plus eight focused extraction and experiment tests. The independent code reviewer repeated five tests and 14 malformed-input probes and closed the scorer and embedding findings. The Pinned MiniLM replay reproduced all 175 original-note rankings. The application runtime files match the browser-tested baseline. The final Linux verification log SHA-256 is `f787eca4531c2011b9b4637c8161449bc9a3ebe904c2136210b2b2a70db472a6`.

## Synthetic scale diagnostic

The scale fixture adds 450 generated distractors to the 70 authored development notes and reuses the same 35 questions. The stock runner rejected the larger run at its exact extraction-call guard. A temporary diagnostic launcher observed that all 520 notes were indexed after 521 extraction calls and one `processing_failed` retry. The original harness and threshold were preserved. Existing-pipeline ingestion rose from 6.92 to 165.88 seconds, p95 recall from 84.16 to 133.44 ms, and persisted relationship rows from 262 to 101,347. Required cited sources remained 27/69. On the same 520 notes, original-note hybrid ranking recovered every required note within twenty results for all 35 questions. These figures describe one generated scale workload. Corpus SHA-256 `2a15c020beac39d72af9004d18ea31a240625ed895d705895038f55ab4b6539c`. [Instrumented application receipt](scaling-existing-engine-receipt.json) · [Original-note ranking results](scaling-original-note-retrieval.json)

## Release disposition

The prior independent 003G aggregate and 004 546-note commitment remain historical reports. The original manifest, corpus/key and committed receipts were unavailable in the accessible historical custody locations. No sealed assessment was rerun. Recover the originals with an independent evaluator or use fresh independent holdouts under the existing sprint gates. [Acceptance requirements](../../../../docs/SPRINT.md)

No tested answer strategy qualifies for promotion. Original-note retrieval is the strongest candidate input on these datasets. Use independently checked claim support, explicit temporal and identity scope, and a correction-aware source snapshot before adding a default-off strategy to Remember. Freeze the actual application candidate before admitting it to an independent holdout. The current application has no configured local answer transport or authorized frontier answer endpoint for this candidate.

## Reproduce the development comparisons

Use the pinned MiniLM assets and Python environment in the [offline runner instructions](../../../recall-benchmark/README.md). Run the retrieval comparison without the judgment key. Keep result paths new and score only after each run. In the following commands, point `PYTHON` and `MINILM` to the installed offline assets.

```sh
public=tests/recall-benchmark/architecture-recovery-development
node tests/recall-benchmark/sprint-004-original-retrieval.mjs \
  --notes "$public/corpus.jsonl" --questions "$public/questions.jsonl" \
  --adapter tests/recall-benchmark/sprint-004-model.py --python "$PYTHON" \
  --model-dir "$MINILM" --output "$RANKINGS"
node tests/recall-benchmark/sprint-004-original-retrieval-score.mjs \
  --notes "$public/corpus.jsonl" --questions "$public/questions.jsonl" \
  --judgments "$public/judgments-key.jsonl" --rankings "$RANKINGS" \
  --output "$RETRIEVAL_SCORE"
node tests/recall-benchmark/sprint-004-full-context.mjs \
  --notes "$public/corpus.jsonl" --questions "$public/questions.jsonl" \
  --rankings "$RANKINGS" --rank-arm hybrid --depth 20 --arm indexed \
  --endpoint http://127.0.0.1:55914/v1/chat/completions \
  --model gpt-oss-20b-MXFP4.gguf --reasoning-effort low --max-tokens 1600 \
  --timeout-ms 150000 --output "$ANSWERS"
node tests/recall-benchmark/sprint-004-full-context-score.mjs \
  --notes "$public/corpus.jsonl" --questions "$public/questions.jsonl" \
  --judgments "$public/judgments-key.jsonl" --report "$ANSWERS"
```

Use `--arm direct` for the single-call comparison or omit the ranking arguments for full-note context. The 20B experiment used llama.cpp b13665 on the RTX 5060 with 14 MoE layers offloaded to CPU, one inference slot and a 12,288-token context. Model SHA-256 `27cd6c432c7672cb812a92f611cf3ba7bbc35928262bb1e1253ff4ee6ae35901`. [Pinned model artifact](https://huggingface.co/ggml-org/gpt-oss-20b-GGUF/tree/41e8a94d15d62070b36cf4553a0250717ecf46b8)

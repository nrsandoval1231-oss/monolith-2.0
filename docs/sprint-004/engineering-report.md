# Sprint 004 · Memory intelligence recovery

**Promotion status: HOLD.** [Draft PR #78](https://github.com/nrsandoval1231-oss/monolith-2.0/pull/78) remains open at `886eded4901f8d2da33317289b5b864f3968f88b`. Sprint 004 starts from that head in `codex/sprint-004-memory-recovery`. The earlier local Sprint 003G branch at `53eb508` and its verification evidence remain available. The merged comparison base is `813548470c1380e0f94cf2fb3bd869617e3493a9`.

## Starting evidence

The last [paired 003G holdout](../sprint-003g/blind-attempt-04.md) found 0 correctness wins across 240 questions. The current implementation is a PostgreSQL/pgvector shortlist followed by rule-based evidence selection and extractive answers. The holdout executed the database repositories using quantized MiniLM and a fixture extractor. This bypassed the production provider and HTTP boundary. The fixture substitutes source fragments and surface-name detection for semantic extraction. It assigns owner/current metadata and lacks actual values. The two old source diagnostics use separate deterministic embeddings and score source sets. Those diagnostics and the sealed evaluation measure different outcomes.

| Sprint 003G attempt 04 | Main | PR #78 |
| --- | ---: | ---: |
| Exact IDs with answer and evidence | 25/60 | 25/60 |
| Ordinary answers | 34/195 | 34/195 |
| Vague clues | 4/45 | 4/45 |
| Multi-note | 0/45 | 0/45 |
| Date change | 0/30 | 0/30 |
| Factually supporting evidence | 45/221 | 42/221 |
| Exact citation spans | 224/224 | 175/175 |
| Full unanswerable abstention | 12/12 | 12/12 |
| False abstention on known facts | 147/213 | 147/213 |
| Full local recall p95 (including MiniLM) | 158.60 ms | 170.59 ms |

The prior paired experiment had 70/228 complete required source sets in direct retrieval on the candidate and 47/228 in final returned evidence. These check different paths and the aggregate gap does not identify the earliest failure in a particular question. Both retrieval coverage and evidence-to-answer conversion need to be measured.

## Active work

1. Reproduce both public source diagnostics using disposable PostgreSQL 17.12 with pgvector 1.0.0. Compare candidates, eligible passages, rank, selected/cited evidence, chronology and output on shared development cases.
2. Measure lexical, dense, fused and reranked variants under the same corpus. Use source and passage oracles to separate evidence discovery from answer construction. Compare the fixture against alternative extraction and local model-assisted evidence selection.
3. Advance only demonstrated improvements into a frozen candidate. Preserve immutable source revisions, owner bounds, rejection and deletion behavior. Verify existing CI, recovery and desktop/mobile acceptance.
4. Use a separate evaluator and adversarial reviewer. Holdout corpus, prompts, rubric and raw results stay in evaluator custody. Keep aggregate receipts with exact revisions. Retire each exposed holdout and require two fresh complete passes at all Sprint 004 and applicable PRD gates.

The initial public Sprint 004 development set contains 36 notes and 20 questions. It is for diagnosis, model comparison, and regressions. Blind evaluation runs separately. The Sprint 003G aggregate reports are available. The independent raw custody artifacts from those attempts are required for an exact blind replay.

## Local environment

Windows with WSL Ubuntu 24.04, Intel Core Ultra 5 225F (10 cores), 31.5 GiB RAM, RTX 5060 (8,151 MiB total, 6,865 MiB free at initial sample). The dedicated test cluster is loopback-only on port 55744. Only disposable `*_test` databases are in scope. Node 24.21.0 and isolated Python 3.12.14 are installed. Embedding/ranking model downloads and ONNX tensor smoke tests succeeded. No paid APIs or notebook data are involved.

| Model | License | Publisher |
| --- | --- | --- |
| all-MiniLM-L6-v2 | Apache-2.0 | [Model card](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2) |
| BGE small English v1.5 | MIT | [Model card](https://huggingface.co/BAAI/bge-small-en-v1.5) |
| E5 small v2 | MIT | [Model card](https://huggingface.co/intfloat/e5-small-v2) |
| Nomic Embed v1.5 | Apache-2.0 | [Model card](https://huggingface.co/nomic-ai/nomic-embed-text-v1.5) |
| MS MARCO MiniLM L6 reranker | Apache-2.0 | [Model card](https://huggingface.co/cross-encoder/ms-marco-MiniLM-L6-v2) |

## Public diagnostic replay

Both arms used the same public fixtures and disposable PostgreSQL cluster.

| Fixture and metric | Main 8135484 | PR #78 886eded |
| --- | ---: | ---: |
| 100-note exact source sets | 19/24 | 24/24 |
| 100-note required sources | 25/28 | 28/28 |
| 100-note valid spans | 27/27 | 28/28 |
| 100-note recall p95, this run | 76 ms | 65 ms |
| Corrected benchmark exact source sets | 25/26 | 25/26 |
| Corrected benchmark required sources | 31/34 | 31/34 |
| Corrected benchmark valid spans | 31/31 | 31/31 |

Run `node --import tsx tests/synthetic-100.mjs` against a disposable loopback `alpha_test` database for each revision. Run `node --import tsx tests/evidence/memory-engine-2/corrected-baseline/run.mjs "$newFileUrl"` against a fresh disposable loopback `*_test` database for each arm. For main, the launcher was carried over from 886eded into a temporary file alongside the unchanged fixture, since main’s original wrapper requires Docker. The only launcher difference is support for an explicit disposable database URL and cleanup of the corresponding Docker fallback. Windows accepts a file URI for the result path. Each arm keeps its own new result. The original Docker requirement and Windows file-path error were recovered without modifying historical fixtures.

| Public replay receipt | SHA-256 |
| --- | --- |
| Main 100-note | `671b4712d1c2c0ca1ff49a9ef5d473810c9b5093c93bed650fd0fdeB100da691` |
| PR #78 100-note | `37c90685951269ea7094d48f5fc84fb42f21e28bff8deea86f5b9585fbc7b946` |
| Main corrected | `35f36c383afde933e26981e468cce6adbdc4cae16faaca92a8f5149e183d5950` |
| PR #78 corrected | `deda594c8a68739b578610cc35cd1c0125ccB6dbd94ef2dccc074767d5bcd175` |

## First independent commitment

Astra custody froze MONOLITH-S004-INDEPENDENT-01 at 19:00:34 UTC on 2026-12-23, before receiving or inspecting a Sprint 004 candidate. The 546 unique notes and 276 questions span six domains evenly (91 notes and 46 questions per domain). Question denominators include 222 ordinary, 42 unanswerable, eight partial, and four clarification; 234 cases are applicable to factual support. Cross-cutting tags include 60 exact IDs, 54 vague, 52 multi-hop, 18 multi-note, 16 explicit date changes, 29 contradictions, 21 near-duplicate sets, and six quoted-instruction controls. There are 54 judged relationship opportunities.

The manifest commitment is `b226414c51a20d1137fc4f2b26d5ca1b7902ee6131de0ecf424614b317aa3033`. The PR #78 baseline ran once in private custody; its runner receipt hash is `3b9716dec43d1d2b0e8fc095ebaeb423c7efc9acd110c0cafabea677ea1637ef`. Paired scores are withheld while the candidate is under development. The agent shares the host filesystem with builders, so separation relies on private artifact custody and agents’ assigned scopes.

## Development cycle 1

Advance a PostgreSQL lexical and dense shortlist with optional rank fusion. On the shared 36-note corpus, the corrected harness uses OR-term lexical eligibility, real pgvector cosine, channel-specific rank cutoffs, raw query–passage cross-encoder inputs and note-level deduplication. The earlier harness included zero-score lexical rows and used prefixed text for the cross-encoder; its rankings are preserved as a superseded experiment. Corrected comparison revision `5b8bf1df9a9b3e17b31a5f5be02c9cd18ecb01e8`. Empty-gold queries are separate from the 18 source-recovery cases and retrieval depth is not an abstention measure.

| Arm | Precision@5 | Recall@5 | Complete@5 | MRR@5 | nDCG@5 |
| --- | ---: | ---: | ---: | ---: | ---: |
| PostgreSQL lexical, MiniLM run | .211 | .917 | .889 | .824 | .842 |
| MiniLM dense | .233 | 1.000 | 1.000 | .917 | .932 |
| MiniLM RRF, depth 100 | .222 | .972 | .944 | .917 | .917 |
| MiniLM with cross-encoder, depth 100 | .211 | .917 | .889 | .917 | .902 |
| Nomic dense | .233 | 1.000 | 1.000 | .935 | .952 |
| Nomic RRF, depth 100 | .233 | 1.000 | 1.000 | .935 | .945 |
| Nomic with cross-encoder, depth 100 | .211 | .917 | .889 | .917 | .902 |

Warm p95 in milliseconds for MiniLM: query embedding 3.86, lexical SQL 6.49, dense SQL 4.01, local fusion 0.02, and cross-encoding 351.25. Nomic: 27.26, 17.24, 78.98, 0.03 and 370.17 respectively. Preprocessing was 5.09 s for MiniLM and 8.33 s for Nomic. These are per-stage timings from a small corpus. The original PR #78 answer engine p50/p95 was 24.11/43.94 ms end to end with its pinned offline setup on this development corpus.

The [local 4B experiment](https://huggingface.co/Qwen/Qwen3-4B-GGUF) used the publisher’s Apache-2.0 Q4_K_M artifact at `bc640142c66e1fdd12af0bd68f40445458f3869b` (SHA-256 `7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5`) and [llama.cpp b13665](https://github.com/ggml-org/llama.cpp/releases/tag/b13665), with Vulkan on the loopback interface. In an initial 60-row experiment comparing hybrid, cross-encoder, and perfect source IDs, all inference calls returned. A hybrid result stated a replaced appointment date as current. A perfect-source result asserted a person had no further role before directly contradicting that claim. Valid text spans alone admitted both failures. A subsequent run tests strict span checks plus an additional semantic review pass, then uses a separate validation set.

## Development cycle 2 · Stage attribution and independent public validation

The pinned extractor and pinned MiniLM trace at `559c0f4f32cda0c8b5176200cf3a4ec800eb8c6d` completed all 36 notes and all 20 questions. Each required source survived ingestion, preliminary SQL shortlisting and span validation. Two of the 18 evidence-bearing questions first lost a required source in ranked candidate admission. Nine more first lost a required source at the support filter. Seven retained all required sources through citations. The two empty-gold cases are scored separately. The question-level mapping is in the [source stage receipt](../../tests/evidence/memory-engine-2/sprint-004/source-stage-public.json). This analysis unions per-stage sources across subrequests and uses the final response for selected/cited evidence. It measures source loss and leaves factual answer errors to separate adjudication.

| Required source recovery from ranked candidates | K=1 | K=5 | K=10 | K=20 | K=50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Required note occurrences | 15/21 | 19/21 | 19/21 | 19/21 | 19/21 |
| Questions with every required note | 13/18 | 16/18 | 16/18 | 16/18 | 16/18 |

The public reasoning oracle compared whole notes, sentence-level windows, hand-specified gold passages and explicit identity/temporal hints. Exact phrases and expected-term coverage are diagnostics. They are not answer accuracy. The lexical structured oracle missed vague clues and selected distractors. In the initial Qwen source oracle, supplying all gold sources fixed the anemometer dependency case but did not prevent an invented ownership statement. The public empty-gold controls also give the oracle no notes. Abstention in that arm is not a valid analogue of abstention under retrieved distractors. [Reasoning oracle and scoring](../../tests/recall-benchmark/sprint-004-reasoning-evaluation.md)

BGE dense reproduced 97.2% source recall@5 and 94.4% complete@5 on the same dev set. E5 dense reproduced 100% for both. On separate validation, MiniLM dense and MiniLM RRF each reached 97.9% source recall@5 and 95.8% complete@5. Adding the cross-encoder increased MRR@5 from .910 to .931 over RRF, with the same .979 recall and .958 completeness on that validation set. Its separate validation run overlapped with other local tests. The observed timing is descriptive and did not qualify the cross-encoder latency gate.

An independent Astra reviewer authored a separate 40-note, 24-question validation set and reviewed the local 8B synthesis and quote-selection arms. The developer wrote no validation examples. Three incremental availability cases used full-corpus retrieval, so their static answers were graded and as-of execution remained unverified. All 120 model requests completed. The table records the independent reviewer’s static answers, including the distinction between a useful core answer and meeting all predeclared facts.

| Validation arm | Supported core answers | All required facts and disposition | Unsupported released assertions |
| --- | ---: | ---: | ---: |
| PR #78 fixture baseline | 7/24 | 6/24 | 0 invented domain facts, 3 stale responses |
| 8B dense + reviewer | 17/24 | 10/24 | 2 |
| 8B RRF + reviewer | 16/24 | 6/24 | 2 |
| 8B gold-source oracle + reviewer | 17/24 | 8/24 | 2 |
| 8B RRF quote selection + reviewer | 9/24 | 6/24 | 0 newly written factual assertions |
| 8B gold-source quote selection + reviewer | 13/24 | 9/24 | 0 newly written factual assertions |

The PR #78 baseline had 17/17 exact spans and 12/17 citations overlapping independently judged responsive sources. It reported 11 full abstentions, including one response that also quoted decisive text. The generation arms proposed 119 valid spans out of 122. Invalid spans were held from display by the experimental release gate. Both quote-only arms proposed 63/63 exact spans but produced excessive abstention, unnecessary clarification and one false conflict despite valid quotations. The 8B reviewer accepted unsupported negatives including “we did not hire Vale” where the source only ruled out an inference from equipment lending. Other cases inverted “no firing is recorded” into “the kiln has not been fired.” This is a factual reliability failure even with correct source recovery and an apparent self-review pass. [Independent per-case judgments](../../tests/evidence/memory-engine-2/sprint-004/validation-judgments.json)

The 8B runs used [Qwen3-8B Q4_K_M](https://huggingface.co/Qwen/Qwen3-8B-GGUF), publisher revision `7c41481f57cb95916b40956ab2f0b139b296d974`, artifact SHA-256 `d98cdcbd03e17ce47681435b5150e34c1417f50b5c0019dd560e4882c5745785`. Inference used an 8,192-token context on the RTX 5060, with system GPU usage at 7,710/8,151 MiB after load. Full synthesis and model review p95 ranged from 3.08 to 4.43 seconds in the generation arms. These timings exclude upstream SQL ranking. MiniLM dense/RRF is the retained comparison path. Cross-encoding, the structured lexical oracle and both scripted model answer paths remain experimental. The measured evidence does not establish a replacement engine.

## Engineering hardening evidence

- Recall, keyword search and follow-up limits count Unicode code points. Invalid PostgreSQL text (NUL or unpaired surrogate input) now yields an input error rather than a storage failure. The reviewer reproduced the old behavior before the repair. Valid Unicode source offsets remain evidence-bound.
- One eligibility predicate now covers stored rejection state and later owner decisions for recall and graph. An owner with only rejected interpretations does not invoke the embedder. Original notes remain searchable independently.
- The shared database test helper explicitly checks the loopback database URL. Dedicated verification uses disposable databases. GitHub Verification retains both frozen benchmarks and now checks the extraction harness without model downloads.
- The first WSL verification used an archive exported with Windows CRLF conversion. LF-preserving export restored the shell scripts. The next run passed 617/618 tests. Its one backup failure was a wrong-password negative control against a trust-authenticated test database. The test cluster now requires password authentication for the verification database and rejects the negative credential.
- Canonical desktop Chromium and Pixel 7 emulation passed 6/6 at `517caf3` after applying migrations to the disposable QA database. The initial run on an empty schema returned storage errors.

## Reproduce the public comparisons

With Node 24, a freshly initialized loopback PostgreSQL/pgvector `*_test` DB, pinned local model files and the isolated Python environment, use [the offline runner instructions](../../tests/recall-benchmark/README.md) and [the retrieval comparison commands](../../tests/recall-benchmark/SPRINT-004.md). Use the published `sprint-004-development` and `sprint-004-validation` JSONL files for public runs only. Configure output paths outside existing receipt directories so runs never overwrite evidence.

```powershell
node --import tsx tests/recall-benchmark/run.mjs --runtime . --notes $Notes --questions $Questions --model $MiniLM --python $Python --output $Results --trace
node tests/recall-benchmark/sprint-004-stage-report.mjs $Questions $Results $StageReport
node tests/recall-benchmark/sprint-004-local-evidence.mjs --notes $Notes --questions $Questions --rankings $Rankings --endpoint http://127.0.0.1:55844/v1/chat/completions --model Qwen3-8B-Q4_K_M.gguf --arm rrf-d100 --verify --output $SynthesisReport
```

Add `--extractive` for quote selection with the same verification step. The model endpoint must be an offline, loopback-only llama.cpp run with GPU layers enabled. These experiments read synthetic files and exercise model behavior in a benchmark. They do not put model-derived answers into Remember. Reproduce the separate temporal snapshot check with `sprint-004-incremental.mjs` using the validation JSONL and a new output directory.

## Integrated verification and replay

- Runtime checkpoint `58f86dca5e7422f18f6419d8fa120e81e0ac21dc`: WSL Linux `npm run verify` passed typecheck, 624/624 tests across 77 files, and all three builds. The separate extraction checks passed 3/3. The verification database used password authentication and the wrong-password test exercised an actual rejection. Verification log SHA-256 `b44a20b4f38d2d4acf5852bb5b5436005ac7429ebe29954cb00cf04af1eac93d`.
- At the same checkpoint, the unchanged public benchmarks retained 24/24 exact source sets, 28/28 required sources and spans on the 100-note set, and 25/26 exact cases, 31/34 required sources and 31/31 spans on the corrected set. Integrated receipt hashes are `5fbcd81cdc28c1616b019bb1dd813b6af55ccb06f1d1bd0c00f8eb28ff9278c9` and `69053b3cf49b1a8bac2e6c7c6f23f75a35d7e3da6817b63d5c65471436fe7b93`, respectively.
- The encrypted backup/restore drill passed 40/40 against the disposable Linux snapshot at `517caf3`. Reconciliation preserved the surviving source and its eligible relationships while reapplying deletions. The real HTTP lifecycle acceptance passed at `58f86dc`, including a real restart of a separate disposable PostgreSQL cluster. The replay substituted `pg_ctl restart` for the Docker launcher only. [HTTP restart receipt](../../tests/evidence/memory-engine-2/sprint-004/http-restart.json)
- Independent reviews at `517caf3` and `58f86dc` reproduced the synthesis failures, inspected rejection/owner fences and verified Unicode and oracle input repairs. The latter review identified a parent trace that could end with an invalidated child answer. Parent/child request IDs and final abstention now disambiguate a rejected compound answer. The existing concurrency regression covers the terminal trace event. This was diagnostic instrumentation; the previous owner-decision fence already withheld the response.
- The Halcyon before/after snapshots replayed six independent prefix datasets through the exact PR #78 memory pipeline. Once each last required note was available, the engine still failed to complete all three anticipated answers. It named the tram depot without the pantry/R7 for q12 and abstained for q13/q14. These are prefix replays, so they establish source availability at each cutoff and do not measure update lag in a continuously running process. [Public prefix replay](../../tests/evidence/memory-engine-2/sprint-004/incremental-pr78.json)

On the exact integrated runtime with the same 36-note development corpus and pinned MiniLM, the deterministic atomic-row extraction arm indexed all notes. Top-five ranked candidate coverage held at 19/21 required note occurrences in both arms. The pinned extractor retained all required citations on 7/18 cases, while the deterministic segmented rules retained them on 5/18. The earliest support-filter loss moved from 9 to 11 cases. Narrower source segments alone did not repair the interaction between model metadata and legacy support filtering.

## Development cycle 3 · Independent entailment and production parser

On the same 24 public validation questions, the best 8B arm rose from PR #78's **7/24** core answers and **6/24** strict answers to **17/24** core and **10/24** strict. The improvement came with two unsupported assertions in that arm. PR #78 emitted no relationships across the 24 cases, so relationship precision is unavailable and zero returned relationships cannot pass the coverage requirement. The local answer experiments do not assert typed relationship edges.

A separate, pinned DeBERTa-v3-small NLI verification experiment blocked all six adjudicated unsupported assertions when fed joined exact citations, at every predeclared threshold (.5, .8, .9). Checking citations separately falsely passed two. The strongest joined configuration retained four of five supported controls. It still accepted a June 6 date with entailment score .989 when a supplied note explicitly replaced it with June 8. This rules out the verifier alone as a promotion safeguard. [NLI benchmark, pinned asset hashes and limitations](../../tests/recall-benchmark/sprint-004-entailment-report.md)

The separate loopback Qwen 8B extraction experiment is retained on local branch `codex/sprint-004-extraction`, commit `1f0fe662c109a6379dab491ece98c817341ce3a1`. Its benchmark fetch adapter stayed in that experimental branch. Follow-up `9f73c3609e0491d92ed6bdc3efa80ea7aeae63d8` repairs retry accounting and records usage availability and exact adapter/model fingerprints. Five offline tests and the 27-check fast suite passed on the follow-up. The original failed run remains unchanged. The experiment used the existing production prompt, response parser and evidence anchoring plus pinned MiniLM. A single-note run passed and persisted two validated memories and embeddings. A full 36-note run completed 33 notes, rejected three notes after nine recorded `invalid_provenance` failures, and stopped before reading questions. No failed note or question was excluded, so this arm has no answer score. [Content-free failure receipt](../../tests/evidence/memory-engine-2/sprint-004/local-extraction-failure.json)

## Current gate disposition

HOLD. No tested architecture establishes all required facts while preserving source support, temporal correctness and abstention coverage. The local-only experiments leave the existing recall architecture in service with the verified eligibility, input handling and trace changes. MiniLM dense and lexical fusion are viable source candidate channels for further controlled work. Model-based selection, model self-review, standalone NLI and the local production-parser extraction variant each failed a distinct development or validation condition.

The first fresh sealed assessment is still viable because only its isolated PR #78 baseline ran. No Sprint 004 candidate was admitted, no sealed labels were disclosed, and the second confirmation run remains outstanding. The exact Sprint 003G holdout cannot be replayed from published aggregate reports without its private custody artifacts. PR #78 remains an open draft on GitHub. No deployment or personal processing was performed.

The latest verified production-source checkpoint is `30696be024bb7589aa58d3aced6d60f6d07f968f`, with 625/625 tests across 77 files, typecheck, three builds, and three additional extraction tests on Linux. Log SHA-256 `4f886186d76f35d51e7178ed25d732bbbe8772099cbcb92a250ad6b4a8db9049`. The final API review independently verified that fully escaped valid Unicode reaches recall, excess decoded lengths and malformed text fail validation, and other routes retain their original raw size cap. The final trace review passed the concurrent owner-decision test and verified an identical response with tracing on or off; scoped trace events now distinguish child answers from the final overruled response.

The final checkout `680f46558db13bb24db1a7195314fc288ba79036` reran the frozen source gates at 24/24 and 25/26. Receipt SHA-256 values are `2d5224fb897148a137a878f72d84e7d34eb4b2ff069745647aafb531ab6d8846` and `e853768728ef4de9b2957eda5903b3605d0a6a208254cc5ca63c5c061cb4947a`. Runtime files and integration assertions match the verified `30696be` snapshot byte for byte. Each committed public corpus and question file matches the raw hash in its run receipt. Task-owned PostgreSQL and inference servers were stopped after verification. The original Sprint 003G checkout remains clean.

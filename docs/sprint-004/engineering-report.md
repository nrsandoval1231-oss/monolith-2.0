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

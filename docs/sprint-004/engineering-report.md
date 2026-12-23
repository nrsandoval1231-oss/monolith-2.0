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

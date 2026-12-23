# Sprint 003G sealed holdout attempt 04

Candidate b5b263a959e4175ec1037e2b9dfe8e7b33f169b8 did not meet the promotion gates.

Baseline 813548470c1380e0f94cf2fb3bd869617e3493a9 and candidate answered the same 240 questions over 540 synthetic notes, with 48 questions in each of five domains. Both receipts match the corpus, prompts, runner, embedder, lockfile, model, and tokenizer hashes. Each arm had its own database. The manifest commitment is `635545516a0acc8b1eef16d617dde8d1cf1263e2b4015411b6bac5397683525a`.

The answer correctness comparison had zero wins, 240 ties, and zero losses. The ordinary comparison had 195 ties and a 0.0 percentage-point change. The candidate emitted no relationship suggestions. The baseline emitted 180 suggestions, 168 of which lacked support. Neither arm emitted grounded edges. The baseline supplied complete supporting sources for three date questions that the candidate did not. Both arms failed every date question. Each of those baseline answers displayed the dates in relevant quotes and then asked for clarification on a date already tied to the project named in the prompt.

## Gate results

| Metric | Baseline | Candidate | Gate | Result |
|---|---:|---:|---:|---|
| Exact ID accuracy | 25/60 (41.7%, 95% CI 30.1–54.3%) | 25/60 (41.7%, 95% CI 30.1–54.3%) | ≥99% | Fail |
| Paraphrased clue accuracy | 4/45 (8.9%, 95% CI 3.5–20.7%) | 4/45 (8.9%, 95% CI 3.5–20.7%) | ≥90% | Fail |
| Multi-note accuracy | 0/45 (0.0%, 95% CI 0.0–7.9%) | 0/45 (0.0%, 95% CI 0.0–7.9%) | ≥90% | Fail |
| Ordinary accuracy | 34/195 (17.4%, 95% CI 12.8–23.4%) | 34/195 (17.4%, 95% CI 12.8–23.4%) | ≥95% | Fail |
| Factually supporting evidence | 45/221 (20.4%, 95% CI 15.6–26.2%) | 42/221 (19.0%, 95% CI 14.4–24.7%) | 100% | Fail |
| Citation and span validity | 224/224 (100.0%, 95% CI 98.3–100.0%) | 175/175 (100.0%, 95% CI 97.9–100.0%) | 100% | Pass |
| Full-unanswerable abstention | 12/12 (100.0%, 95% CI 75.8–100.0%) | 12/12 (100.0%, 95% CI 75.8–100.0%) | ≥95% | Pass |
| Unsupported grounded edges | 0 | 0 | 0 | Pass |
| Local recall p95 | 158.60 ms | 170.59 ms | <500 ms | Pass in local runner |

The runner measured local per-question recall, including its local embedding path. There were no remote provider calls or charges.

## Additional metrics

| Metric | Baseline | Candidate |
|---|---:|---:|
| Correctness, all questions | 46/240 (19.2%, 95% CI 14.7–24.6%) | 46/240 (19.2%, 95% CI 14.7–24.6%) |
| Correctness with support, eligible questions | 29/221 (13.1%, 95% CI 9.3–18.2%) | 29/221 (13.1%, 95% CI 9.3–18.2%) |
| Exact answer and supporting quotation | 25/60 (41.7%, 95% CI 30.1–54.3%) | 25/60 (41.7%, 95% CI 30.1–54.3%) |
| All required notes returned, exact ID | 25/60 (41.7%, 95% CI 30.1–54.3%) | 25/60 (41.7%, 95% CI 30.1–54.3%) |
| All required notes returned, all eligible | 50/228 (21.9%, 95% CI 17.0–27.7%) | 47/228 (20.6%, 95% CI 15.9–26.3%) |
| All required notes in direct retrieval | 64/228 (28.1%, 95% CI 22.6–34.2%) | 70/228 (30.7%, 95% CI 25.1–37.0%) |
| Ambiguous-name distractor accuracy | 5/15 (33.3%, 95% CI 15.2–58.3%) | 5/15 (33.3%, 95% CI 15.2–58.3%) |
| Date change accuracy | 0/30 (0.0%, 95% CI 0.0–11.4%) | 0/30 (0.0%, 95% CI 0.0–11.4%) |
| Clarification | 0/15 (0.0%, 95% CI 0.0–20.4%) | 0/15 (0.0%, 95% CI 0.0–20.4%) |
| Partial answer and missing field | 0/18 (0.0%, 95% CI 0.0–17.6%) | 0/18 (0.0%, 95% CI 0.0–17.6%) |
| Known fact in partial questions | 7/18 (38.9%, 95% CI 20.3–61.4%) | 7/18 (38.9%, 95% CI 20.3–61.4%) |
| Explicitly missing field in partial questions | 5/18 (27.8%, 95% CI 12.5–50.9%) | 5/18 (27.8%, 95% CI 12.5–50.9%) |
| False abstention on known facts | 147/213 (69.0%, 95% CI 62.5–74.8%) | 147/213 (69.0%, 95% CI 62.5–74.8%) |
| Hallucination | 0/240 (0.0%, 95% CI 0.0–1.6%) | 0/240 (0.0%, 95% CI 0.0–1.6%) |

The issued source markers and quotation spans all matched their notes. Factually supporting evidence required every decisive cited note and relevant supplemental citations. Off-topic output harmed support and could leave the requested fact unanswered. The response review recorded fabricated or corrupted factual assertions and invalid citation spans as hallucinations.

## Correctness by domain

| Domain | Baseline | Candidate |
|---|---:|---:|
| Business | 2/48 (4.2%, 95% CI 1.2–14.0%) | 2/48 (4.2%, 95% CI 1.2–14.0%) |
| Engineering | 13/48 (27.1%, 95% CI 16.6–41.0%) | 13/48 (27.1%, 95% CI 16.6–41.0%) |
| Financial | 15/48 (31.2%, 95% CI 19.9–45.3%) | 15/48 (31.2%, 95% CI 19.9–45.3%) |
| Personal | 8/48 (16.7%, 95% CI 8.7–29.6%) | 8/48 (16.7%, 95% CI 8.7–29.6%) |
| Projects | 8/48 (16.7%, 95% CI 8.7–29.6%) | 8/48 (16.7%, 95% CI 8.7–29.6%) |

## Local runner resources

| Metric | Baseline | Candidate |
|---|---:|---:|
| Recall p50 | 101.28 ms | 94.92 ms |
| Recall p95 | 158.60 ms | 170.59 ms |
| Recall p99 | 232.50 ms | 226.07 ms |
| Ingestion | 58,011 ms | 55,852 ms |
| End-to-end run | 81,738 ms | 78,924 ms |
| Peak runner RSS | 257,500 KiB | 250,048 KiB |
| Logged storage across runner relations | 2,825,028 bytes | 2,825,028 bytes |
| Cost | $0.00 | $0.00 |

Both arms returned all 240 outputs. Storage and memory figures use the runner’s logged relation bytes and its peak process RSS.

The evaluator retains the detailed scoring metrics and both private
failure records. The aggregate metrics receipt SHA-256 is
`728d48920cc8ec346155c9c35bae32f18f1eb5e8a6c64d953e4d0114824c74dc`.

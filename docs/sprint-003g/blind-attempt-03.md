# Sprint 003G blind holdout, attempt 03

The candidate missed the exact identifier, vague clue, multi-note, ordinary answer, and evidence support gates. It passed the full-abstention, citation validity, unsupported relationship, and local p95 latency gates.

Both runtimes ingested all 500 notes and returned all 225 questions in the committed order. Manifest `21a9a4bb4059d054af47210d64a08a88a8a180f947c9bcaaac9e3c6d393038c3`. The run receipts agree on the corpus, questions, runner, embedder, dependency lockfile, model, and tokenizer fingerprints. Each arm used a separate fresh database. The metered token and cost counters were zero.

Baseline `813548470c1380e0f94cf2fb3bd869617e3493a9`. Candidate `9db5f2e7914fbc56b476c79ad2a31ae59824a482`.

The percentages in parentheses include descriptive 95% Wilson intervals. A win is a favorable item-level change. Category memberships overlap and questions share scenario families.

| Measure | Baseline | Candidate | Change, pp | Wins / ties / losses |
|---|---:|---:|---:|---:|
| Overall correctness | 102/225 (45.3%, 39.0–51.9) | 103/225 (45.8%, 39.4–52.3) | +0.44 | 1 / 224 / 0 |
| Exact identifier correctness | 38/50 (76.0%, 62.6–85.7) | 38/50 (76.0%, 62.6–85.7) | +0.00 | 0 / 50 / 0 |
| Exact identifier evidence | 38/50 (76.0%, 62.6–85.7) | 38/50 (76.0%, 62.6–85.7) | +0.00 | 0 / 50 / 0 |
| Vague clue correctness | 31/50 (62.0%, 48.2–74.1) | 31/50 (62.0%, 48.2–74.1) | +0.00 | 0 / 50 / 0 |
| Vague clue evidence | 31/50 (62.0%, 48.2–74.1) | 31/50 (62.0%, 48.2–74.1) | +0.00 | 0 / 50 / 0 |
| Multi-note correctness | 10/60 (16.7%, 9.3–28.0) | 10/60 (16.7%, 9.3–28.0) | +0.00 | 0 / 60 / 0 |
| Multi-note evidence | 10/60 (16.7%, 9.3–28.0) | 10/60 (16.7%, 9.3–28.0) | +0.00 | 0 / 60 / 0 |
| Ordinary answer correctness | 79/190 (41.6%, 34.8–48.7) | 79/190 (41.6%, 34.8–48.7) | +0.00 | 0 / 190 / 0 |
| Ordinary answer evidence | 79/190 (41.6%, 34.8–48.7) | 79/190 (41.6%, 34.8–48.7) | +0.00 | 0 / 190 / 0 |
| Evidence support | 82/200 (41.0%, 34.4–47.9) | 82/200 (41.0%, 34.4–47.9) | +0.00 | 0 / 200 / 0 |
| Correct and supported | 79/200 (39.5%, 33.0–46.4) | 79/200 (39.5%, 33.0–46.4) | +0.00 | 0 / 200 / 0 |
| All required notes in returned retrieval | 82/200 (41.0%, 34.4–47.9) | 82/200 (41.0%, 34.4–47.9) | +0.00 | 0 / 200 / 0 |
| Abstention and ambiguity handling | 23/35 (65.7%, 49.2–79.2) | 24/35 (68.6%, 52.0–81.4) | +2.86 | 1 / 34 / 0 |
| Fully unanswerable abstention | 23/25 (92.0%, 75.0–97.8) | 24/25 (96.0%, 80.5–99.3) | +4.00 | 1 / 24 / 0 |
| Clarification handling | 0/5 (0.0%, 0.0–43.4) | 0/5 (0.0%, 0.0–43.4) | +0.00 | 0 / 5 / 0 |
| Partial-answer handling | 0/5 (0.0%, 0.0–43.4) | 0/5 (0.0%, 0.0–43.4) | +0.00 | 0 / 5 / 0 |
| Explicit false abstentions | 74/190 (38.9%, 32.3–46.0) | 78/190 (41.1%, 34.3–48.2) | +2.11 | 0 / 186 / 4 |
| Material hallucinations | 0/225 (0.0%, 0.0–1.7) | 0/225 (0.0%, 0.0–1.7) | +0.00 | 0 / 225 / 0 |
| System errors | 0/225 (0.0%, 0.0–1.7) | 0/225 (0.0%, 0.0–1.7) | +0.00 | 0 / 225 / 0 |

Every actual citation index and span resolved to its original note text. Citation occurrences were 285/285 (100.0%, 98.7–100.0) for baseline and 274/274 (100.0%, 98.6–100.0) for candidate. Citation validity, relevance, and support for every requested fact are scored independently. The retrieval diagnostic uses the returned evidence-stage list from recall with a requested limit of five. The runner also exports a distinct direct-id list.

Baseline returned 216 suggested relationship occurrences on 51 items. Among them, 174 lacked support for the stated type across 44 items, including 52 cross-subject shared-project suggestions and 122 potential conflicts with no contradictory assertions in the same scope and time. Candidate returned zero relationship occurrences. The graph statuses were suggested. No unsupported graph claim was stated in either visible answer. Neither arm offered a determinate missing value on a fully unanswerable item.

Exact-ID failures in four paired rows shifted from irrelevant excerpts to explicit refusals. The candidate correctly abstained on one additional fully unanswerable item. Both arms returned generic unavailability on all five ambiguous items. Both retrieved and cited the recorded field in three of five partial rows and failed to acknowledge the missing field.

## Resource measurements

| Measure | Baseline | Candidate |
|---|---:|---:|
| Recall p50, ms | 110.85 | 83.90 |
| Recall p95, ms | 269.18 | 152.28 |
| Recall p99, ms | 372.13 | 194.69 |
| Recall p100, ms | 469.62 | 290.21 |
| Ingestion, ms | 60863 | 57830 |
| Measured wall time, ms | 87714 | 75942 |
| Runner process CPU user, ms | 16003.8 | 13763.2 |
| Runner process CPU system, ms | 2951.7 | 3592.4 |
| Runner process max RSS, MiB | 252.46 | 248.93 |
| Metered table row bytes | 3503428 | 3503428 |
| `captures` rows | 500 | 500 |
| `memories` rows | 500 | 500 |
| `memory_embeddings` rows | 500 | 500 |
| `memory_relationships` rows | 5876 | 5876 |
| `note_relationships` rows | 0 | 0 |
| `processing_jobs` rows | 500 | 500 |
| Ingestion extraction calls | 500 | 500 |
| Ingestion embedding calls | 500 | 500 |
| Recall extraction calls | 0 | 0 |
| Recall embedding calls | 202 | 202 |

Recall latency is the nearest-rank percentile of elapsed time around the local recall service call, including local retrieval and response assembly. The measurements came from one local run per arm with no remote inference. Process CPU and RSS apply to the Node runner. Reported table row bytes cover the six listed tables.

## Audit artifacts

The scoring receipt contains complete domain and category tables, interval endpoints, paired transitions, runtime fingerprints, and raw artifact hashes. Failure records preserve the sealed question order, expected facts, actual answers, and citation judgments.

Scoring used the original answer parts and numbered citations. The judge resolved spans against the committed title and body, matched canonical facts in their stated entity and time, and manually reviewed exceptions for both arms. No items were removed, rerun, or replaced. The holdout author also performed the adjudication.

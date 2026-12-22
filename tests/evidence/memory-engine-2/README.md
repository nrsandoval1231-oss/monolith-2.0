# Memory Engine 2.0 verification

The [corrected acceptance run](corrected-baseline/README.md) supersedes the
historical comparison below. The two comparisons used different fixtures and
denominators. Use the corrected receipts when reviewing Sprint 003.

## Historical comparison · superseded

The comparison uses the unchanged 14-note synthetic corpus and 25 questions
from 003A. An additional capture exercises failed extraction. The profiling
runner fixes application-generated IDs and capture times for repeatable
tie-breaking. Its deterministic embeddings give unrelated text identical
vectors. The profiles exercise retrieval and evidence fences without measuring
the relevance, latency or cost of a paid embedding/model request.

| Measure | Before | After |
| --- | ---: | ---: |
| Whole query cases meeting fixture source expectations | 15/25 | 17/25 |
| Expected sources retrieved at five | 14/31 | 20/31 |
| Exact keyword queries with expected note at five | 6/6 | 6/6 |
| Vague-clue queries with any expected note at five | 6/6 | 6/6 |
| Vague-clue queries with every required note at five | 5/6 | 5/6 |
| Exact valid spans / all emitted citations | 34/34 | 40/40 |
| Correct abstentions / six labeled unanswerable cases | 4/6 | 4/6 |
| Unexpected source returns | 20 | 20 |
| Queries marked as lacking some or all evidence | 10/25 | 11/25 |
| Keyword p95, 30 local repository reads | 2.48 ms | 2.63 ms |
| Recall p95, 25 local reads with deterministic embedding | 17.54 ms | 32.30 ms |
| Matching original passages after forced extraction failure | 0 | 1 |

[Before receipt](before.json) uses the main implementation at `d96eeb5` with
the benchmark-only 003A commit `25a3d65c37bfeb8d22a6f8205f9dd99d2ae90c2a`.
[After receipt](after.json) uses integrated runtime
`f02fd5d470c41cb1c310c82021b9040339b9568a`. The initial frozen receipt under
[003A](../../UNIVERSE_BASELINE.md) predates deterministic ID tie-breaking and
reports its own counts. The small local sample cannot establish archive-scale
retrieval targets. Human connection precision and contextual usefulness are
unmeasured.

The final runtime retrieved all three named source notes for both the original
and renamed questions. It identified the lack of a source-backed relationship
assertion in both. Both temporal queries returned zero of two expected sources.
The original overlap query returned one of three, and the renamed overlap
returned none. The original counterfactual found no supporting note. Two of the
six unanswerable cases returned unrelated evidence. The receipts give
question-level failures, unexpected results and abstentions.

The frozen corpus retained two temporal follow-up edges and had no verified
cross-project edges. A separate persisted worker regression supplies explicit
mirrored statements. It records Aster → Beryl as delegation from “Aster
delegates authorized engineering missions to Beryl” and “Beryl executes
authorized engineering missions delegated by Aster”. It records Cobalt →
Beryl as independent verification from “Cobalt independently verifies work
delivered by Beryl” and “Beryl’s work is independently verified by Cobalt”.
Each relationship uses the existing revision-specific source validation, and
editing Beryl invalidates the two edges. Candidate generation uses lexical,
collection and vector signals. The new relation classifier recognizes bounded
explicit statements. Broad semantic inference across implicit dependencies
and human usefulness thresholds remain open.

## Reproduce

Use Windows with Docker and repository dependencies installed. The command
launches a unique disposable loopback database and writes a synthetic report
to the ignored `.tmp` folder.

```powershell
node --import tsx tests/run-universe-baseline.mjs
```

Linux verification on the integrated runtime used disposable PostgreSQL 17
and passed all 456 tests across 67 files, typecheck and all builds. The
standalone encrypted-restore and deletion reconciliation drill passed 40/40.
The applicable Chromium desktop and mobile canonical tests exercised exact
source navigation, including direct matching after missing extraction, and
the persisted Universe. Synthetic fixture tests cover ownership, stale
revisions and deletion. Provider availability and live quality remain open.

## Operating estimate

GPT-6.2 Sol standard short-context pricing is $2 per million uncached input
tokens, $0.10 per million cached input tokens and $10 per million output
tokens including reasoning. Embeddings with text-embedding-3-small are $0.02
per million input tokens at 1,536 dimensions. At 2.3 million uncached input,
0.75 million output and 2 million embedding tokens per month, usage would
cost an estimated $12.14 before retries, cache writes or other billable usage.
These are example token volumes. The persistent $24 UTC monthly control
reserves costs before requests, and the existing $25 provider project limit
remains an operator setting.

Sources: [GPT-6.2 Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol),
[embedding model](https://developers.openai.com/api/docs/models/text-embedding-3-small),
[provider spend limits](https://developers.openai.com/api/docs/guides/spend-limits).

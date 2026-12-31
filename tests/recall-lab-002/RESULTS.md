# Recall Lab 002 results

**HOLD. No qualifying answer engine.** Application delivery reproduced Lab 001 exactly. Both deterministic answer readers failed by abstaining on too many answerable questions. Independent semantic grades are unavailable. No blind data was requested from the evaluator or opened. No model inference, paid API, private notebook, deployment or merge was used.

## Application delivery

The [run receipt](receipts/receipt.json) and [summary](receipts/summary.json) cover one serial pass through the authenticated application route at a224bd6 on the verified 277,383,467-byte corpus. There were 500 first attempts, 500 validated fixture handoffs, zero missing traces and zero fallbacks. No rows were replaced. The [offline replay audit](receipts/7e7c9db06ab2bb42cd4978abdbd5ff668aa6624067591779a7f6888ece9f46f8.experiment.json) reconstructed and checked all writer inputs. The [protocol](receipts/cb70d7d3d47db6d92742ed22cc667fead907459ae9337145caf4675b6ed5c216.candidate.json) binds the measured implementation. The ordered SHA-256 of first writer hashes was `fd65b85aab5c14aa289a8689e5dc6b1c87d73d3ee83a6f1b54b6d8c106ed89ed`, identical to [Lab 001 intent](../recall-lab/receipts/clean/audit.json). No paired delivery gains or losses against that champion. Relative to B's 341 intact and 422 complete conversations, the gains remain 120 and 44.

| Category | Cases | Intact | All conversations | Conversational outputs | Literal matches |
| --- | ---: | ---: | ---: | ---: | ---: |
| Single session, user | 64 | 64 | 64 | 45 | 7 |
| Single session, assistant | 56 | 56 | 56 | 4 | 0 |
| Single session, preference | 30 | 29 | 30 | 3 | 0 |
| Multiple sessions | 121 | 115 | 119 | 57 | 0 |
| Temporal reasoning | 127 | 125 | 125 | 50 | 0 |
| Knowledge update | 72 | 72 | 72 | 56 | 10 |
| Answerable | 470 | 461 | 466 | 215 | 17 |
| Abstention | 30 | — | — | 14 | — |

First and final fixture inputs agree. One required message set was missing at ranking and eight additional sets were incomplete at delivery. Of 470 relevant conversation sets, 469 reached ranking and 466 the writer. All 512 direct passage spans were exact. Zero invalid claim references, undeclared omissions or silent clips. The app flagged one single-session preference claim. Replaying the synthetic copy fixture found one unverified value in a verbatim sentence with one cited line and no contradiction warnings. Exact quotation alone cannot establish support. Claim review remains outstanding for any real reader.

Application latency p50/p95 was 1,842/5,033 ms, with a maximum of 8,032 ms. First input p50/p95 was 43,125/43,167 bytes and maximum 43,180 of 43,200 bytes. Total measured execution was 1,561.7 seconds, including fixture ingestion. Summed per-case harness CPU was 915.3 seconds. Process peak RSS was 1,761,156 KiB. These figures exclude server memory. Development checks and some browser tests overlapped delivery, so timings describe this workspace under load. Repository verification ran separately.

## Answer experiments

1. The [scheduling and expense competition](development/README.md) showed strong template dependence. The [frozen structured diagnostic](receipts/diagnostic.json) at fe045f5 returned null on all 500 questions. At most 30 could receive credit. The fixture copied claim is never counted as an answer.
2. After observing this public aggregate failure, we changed the underlying architecture to conversational sentence retrieval and extraction. The [new generator](development/conversation.ts) creates 700 training histories and 350 separate development histories with different subjects, places and wording. Each has seven lines, including similar topics, role swaps and speculative distractors. The fitted logistic model uses training proposals only. [Two runs](development/conversation.json) reproduced SHA-256 `2afe678cef155436ca5115f60525bdb78538d3914b915bd1fdfd53c6e8702f92`. Plain lexical ranking grounded 25/350. Speaker and uncertainty filtering reached 250 with 225 gains and no losses. Logistic scoring tied at 250, trading 50 gains for 50 losses. Typed extraction added name and location checks, achieving 350 with 100 gains and no losses over the retained filtered reader. These are narrow, repeated development patterns. The score is exploratory.
3. The [conversational diagnostic](receipts/conversation.json) at aa90faa used the same writer inputs. It returned 229 answers with 229 exact source spans and 271 nulls. Of 470 answerable questions, 255 received nulls. Of 30 abstention cases, 16 received nulls and 14 received answers. Even giving full credit to every non-null answer on answerable cases and every null on abstention cases yields a ceiling of **231/500**. Literal matches improved by 17, while 14 formerly correct abstention decisions regressed. This does not measure semantic correctness. Reader-only median/p95 times were 4.33/10.07 ms for the ledger and 5.19/13.60 ms for the conversational reader. The latter uses no trained weights. It cannot jointly reason across multiple selected sentences. Neither diagnostic passes through final application answer validation, and neither qualifies for promotion.

The public corpus was previously studied and these results cannot demonstrate generalization. No public question, answer, failure example or grade was used in training. No additional search against the public labels is appropriate. The desktop and independent evaluation remain necessary. The local synthetic compatibility checks exercised the real adapters and database with a mocked transport only. No evidence establishes model compatibility, actual desktop GPU throughput, independent semantic correctness or a second 475/500.

## Verification and recovery

Executable head `0d290d218a027e5be5006b59b7aa93ae98fd7480` added only explicit typing after the conversational diagnostic, plus its receipt. A clean isolated `npm run verify` passed type checking, **899 tests across 87 files** including the restore drill, and the production web build. Vitest ran for 361.94 seconds. Vite warned about the existing 975 kB ExploreScene chunk. No test or product deadlines changed. Earlier attempts included four test timeouts, a TypeScript inference error corrected at this head, and single timeouts on the matrix and dense graph in separate runs.

The successful isolated test used Node 24.22.3, PostgreSQL 17.12, pgvector 0.8.0 and a new disposable test database on tmpfs. Use an isolated SCRAM cluster and a Unix socket for the suite. The temporary cluster used 512 MB shared buffers, JIT off, minimal WAL, zero WAL senders and no synchronous commit, fsync or full page writes. These settings are exclusively for disposable test fixtures. Database planner settings were `join_collapse_limit=1`, `from_collapse_limit=1`, `random_page_cost=1`, `max_parallel_workers_per_gather=0`. Run no concurrent workloads. The separate `npm run verify:fast -- --base 4b5d105 --db` used literal loopback TCP without URL options and passed 36 checks.

The two affected Playwright suites passed 36 desktop/mobile cases and one production CSP case with WebGL. Initial browser startup needed an empty ignored .env file. The CSP check timed out twice at 30 seconds, then passed in 19.6 seconds unchanged. Browser screenshots generated by the tests stayed local. No application source changed after the delivery run.

The [runbook](README.md) explains recovery. To regenerate the additional comparison, run these commands at the repository root after delivery.

```sh
export DATASET=.tmp/lab002/corpus.json
node --import tsx tests/recall-lab-002/development/conversation.ts
node --import tsx tests/recall-lab-002/predict.ts .tmp/lab002/delivery .tmp/lab002/conversation --conversation
```

The private workspace archive `.tmp/recall-lab-002.tar.gz` has SHA-256 `ad16ad64d5d0791dfe97c259514e94e6f86d0721672e035e561fbc51c1ad501a`. Extract under an empty `.tmp/lab002` for the application traces, deterministic predictions and literal checks, development checkpoints, verification logs and warning replay. Obtain the separately pinned dataset through the harness. The archive contains no model judgments or blind inputs. No raw questions, quoted predictions or model weights from external servers are committed.

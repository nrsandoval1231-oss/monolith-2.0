# Recall Lab 001 results

**Recommend the deterministic `intent` selector for further review.** On the pinned 500-question LongMemEval-S benchmark, it delivered every required message intact for 461/470 answerable questions (98.1%) and represented every required conversation for 466/470 (99.1%). Both scores exceed the 400 and 433 thresholds. Against PR #91 B, these are 120 and 44 additional successes, or 25.5 and 9.4 percentage points, with **zero paired losses** on either measure.

The [predeclared primary](freeze.json), `fusion`, independently cleared both thresholds at 457 and 463. The [recommendation](SELECTION.md) was made after comparing 21 frozen selectors. Sixteen passed both numeric tests. No post-evaluation tuning occurred. The [clean audit](receipts/clean/audit.json) matched every ordered writer hash, case metric and category comparison for both finalists. Keep both PRs in draft. No production, deployment, inference, paid API or private-data changes.

[Sortable leaderboard](receipts/official/leaderboard.html) · [Full paired results and category breakdowns](receipts/official/leaderboard.json) · [Reproduction](RUNBOOK.md) · [Review scope](REVIEW.md)

## How the winner works

Group adjacent eligible sentences into complete speaker turns. Keep the imported header with the first turn. Compute stem overlap and inverse frequency among the candidate turns. Transfer part of the adjacent speaker's relevance so that a short follow-up can still rank highly. Include a decreasing prior from the retrieval order. Strip polite requests before detecting whose statement is being sought. Favor owner statements for personal questions, give a smaller preference to replies when advice is requested, and balance both sides for comparisons. Apply a moderate cost penalty and take whole turns that fit. Recompute each source's marginal byte cost with the production measurements, including gaps, heading and date annotations. Report every omission and partial source. Restore chronological order, number items contiguously and reopen each delivered span at its Unicode source offsets.

The main benefit came from changing the unit of selection. A complete exchange may spend thousands of characters on the other speaker. A whole turn retains its exact source while leaving room for supporting turns from other conversations. Pure density improved both scores, but lost six previously intact cases. Rarity or diversity alone did not satisfy both gates. The [implementation](research.ts) is isolated in the lab. No production configuration is enabled.

## Frozen competition

All cells are counts out of 470. Paired columns show gains / losses relative to B. The extra 30 abstention questions were run, with null evidence metrics. Their answer quality is unknown.

| Selector | Intact | Paired | Conversations | Paired |
|---|---:|---:|---:|---:|
| A | 12 | 2 / 331 | 465 | 43 / 0 |
| B | 341 | 0 / 0 | 422 | 0 / 0 |
| rarity | 379 | 64 / 26 | 435 | 29 / 16 |
| density | 434 | 99 / 6 | 450 | 33 / 5 |
| diverse | 313 | 35 / 63 | 454 | 35 / 3 |
| combined | 386 | 71 / 26 | 455 | 36 / 3 |
| hybrid | 453 | 112 / 0 | 461 | 39 / 0 |
| owner | 459 | 118 / 0 | 466 | 44 / 0 |
| exchange | 458 | 118 / 1 | 467 | 45 / 0 |
| timeline | 458 | 119 / 2 | 467 | 45 / 0 |
| reserve | 455 | 117 / 3 | 466 | 44 / 0 |
| cover | 457 | 118 / 2 | 468 | 46 / 0 |
| mmr | 455 | 117 / 3 | 467 | 45 / 0 |
| dialogue | 458 | 117 / 0 | 466 | 44 / 0 |
| intent | 461 | 120 / 0 | 466 | 44 / 0 |
| gb | 383 | 68 / 26 | 437 | 27 / 12 |
| mlp | 390 | 71 / 22 | 469 | 47 / 0 |
| pointwise | 411 | 84 / 14 | 467 | 45 / 0 |
| pairwise | 412 | 87 / 16 | 467 | 46 / 1 |
| attention | 446 | 107 / 2 | 466 | 44 / 0 |
| blend | 453 | 112 / 0 | 462 | 40 / 0 |
| knapsack | 452 | 111 / 0 | 466 | 44 / 0 |
| fusion | 457 | 116 / 0 | 463 | 41 / 0 |

A is a separate application comparator. B, rarity, density, diverse and combined form the initial five. Subsequent deterministic challengers tested speaker intention, exchange support, temporal cues, reserved source coverage, diminishing returns over query terms and topics, and token redundancy. The tree baseline is gb. The auxiliary mlp uses scikit-learn. Pointwise, pairwise and attention are independently trained PyTorch networks. Blend, knapsack and fusion combine learned and deterministic scoring. The knapsack allocation uses a 64-character grid followed by exact byte checks. The MMR variant uses token overlap with the selected prefix as its redundancy estimate.

### Category results

Each pair gives intact questions / questions with full conversation coverage.

| Category | Answerable | B | intent | fusion | PyTorch attention |
|---|---:|---:|---:|---:|---:|
| Knowledge update | 72 | 63 / 71 | 72 / 72 | 72 / 72 | 72 / 72 |
| Multi-session | 121 | 79 / 111 | 115 / 119 | 114 / 117 | 110 / 120 |
| Assistant | 56 | 32 / 38 | 56 / 56 | 56 / 56 | 55 / 56 |
| Preference | 30 | 13 / 28 | 29 / 30 | 29 / 30 | 25 / 30 |
| User | 64 | 58 / 64 | 64 / 64 | 64 / 64 | 64 / 64 |
| Temporal reasoning | 127 | 96 / 110 | 125 / 125 | 122 / 124 | 120 / 124 |

The winner's nine intact misses consist of one absent from retrieval and eight with a required turn ranked but omitted. None was attributed to fragmentation. Six misses were multi-session, two temporal and one preference. The coverage-first challenger `cover` reached 468 conversations but delivered four fewer complete message sets than `intent`.

### Validation and training

The procedural 100-question partition included 96 answerable and four abstention questions. B reached 68 / 87, fusion 92 / 94 and intent 94 / 96. Prior public measurements and the exploratory subset make the full corpus unsuitable as a new independent generalization test. No LongMemEval question, feedback, answer or annotation trained the models. The development loop moved entirely to synthetic inputs after the ML amendment.

The [synthetic corpus](receipts/training/generator.json) has 1,200 training, 250 development and 250 sealed scheduling questions. The three partitions have disjoint banks of topics, names and templates. The generator rejected 384 exact or near-duplicate draws. The [training registry](receipts/training/fit.json) preserves the three rounds of trees and auxiliary MLPs. Hard negatives came only from training. Higher-capacity variants tied and were rejected on size. Scikit-learn MLPs reached their iteration caps. The [neural registry](receipts/training/neural-fit.json) preserves all 16 epochs of each PyTorch model. The [weights](receipts/training/networks.json) require no remote service.

The standard development budget saturated at 219/219 for all learned rankers. A tighter [stress comparison](receipts/training/stress-competition.json) separated gb at 172, attention at 161 and the new fusion at 161. The [first round](receipts/round1/dev-competition.json) motivated testing intent and combining tree and neural confidence with explicit retrieval priors. On the [synthetic seal](receipts/training/sealed-competition.json), gb and attention delivered 219/219 intact, fusion 211 and intent 204. Tree performance transferred poorly to the broader public benchmark. On the [fresh fourth bank](receipts/training/fresh.json) generated after committing the recommendation, both finalists reached 218/219 intact and 219/219 conversations. These checks share a generator and do not replace external holdouts. No real personal notebook has been tested.

### Costs and checks

Four CPU cores, no exposed NVIDIA device, zero LLM calls, zero model tokens and zero incremental spending. The [original four control shards](receipts/official/controls.json) took 1,927–2,298 seconds each, concurrently. Of 1,000 original requests, 19 A and 29 B calls had no writer after SQL timeouts. Serial retries recovered 47. The last B trace succeeded with replay paused. All deadlines were unchanged. No scored control was replaced. Final B p95 application latency was 12.48 s under load. The refreshed controls had 506/506 exact A citations and 522/522 exact B citations. A had 15 undeclared clips across 14 questions. B and all challenger serializations had zero undeclared omissions or clips. The citation checks on challengers cover source identity and offsets, with no generated claims.

The clean four-worker replay of both finalists took 661.4 s after dataset loading, consumed 1,919 CPU seconds including startup and peaked at 1.90 GiB RSS. Shared preparation p95 was 2.64 s. Ranking and packing alone took 60.5 ms p95 for intent and 708.2 ms for fusion. Including preparation, p95 was 2.69 s and 3.22 s respectively. Serialized p95 was 43,167 and 43,168 bytes under the 43,200 cap. This is a CPU-bound lab implementation, with no production latency claim. The initial parallel run used two precompute processes whose [sampled resource usage](receipts/official/precompute-usage.json) is separate from final aggregation. Their intervals overlap. The clean run recomputed selection and serialization from the same verified SQL candidate pools in an empty output directory. It did not repeat database ingestion.

Intent has zero learned parameters. The PyTorch pointwise, pairwise and attention models have 481, 713 and 930 parameters, occupying 9,964, 14,644 and 19,117 bytes as JSON. Training took 2.46, 8.53 and 6.01 CPU seconds for the recorded epochs. The CPU-only [trees and auxiliary MLP](receipts/training/models.json) used 6,137 and 5,515 bytes. All predictions were checked against Python parity fixtures. Latencies for every challenger are in the leaderboard.

The [intent property receipt](properties-intent.json) records 1,000,000 trials, 384,250 distinct outcomes across pools and 5,014,928 spans, with zero failed properties. A separate [hybrid run](properties-hybrid.json) used the same synthetic cases. See [scope and construction](PROPERTIES.md). No synthetic projection substitutes for database authorization tests.

## Verification record

The frozen comparison and ordered weights are attached to 7ad3ca4. The [post-selection decision](SELECTION.md) was recorded at b64795f before scoring the fourth bank. The original control code is 2ffb31c. The [clean artifacts](receipts/clean/leaderboard.json) were generated from empty selector output using the committed weights. Fresh training directories reproduced models.json, parity.json, networks.json and neural-parity.json byte for byte. The [audit](receipts/clean/audit.json) and the million-trial winner receipt were checked at 3ef508f.

- npm ci, npm run verify:fast -- --base 2ffb31c and npm run build succeeded. Vite reported a large ExploreScene bundle. No application or package sources changed.
- The first focused run passed 97/97 across note evidence, recall, evidence guards, LongMemEval metrics and lab tests.
- The concurrent npm run verify invocation **failed** with 772 passes and 101 failures in 24 of 80 files. Most errors were test deadlines. The run also encountered a missing age binary and cascading failures during test database cleanup. All 101 passed on subsequent isolated runs. All 873 tests therefore passed across runs. There was no single green default verification invocation.
- The affected files were rerun with separate disposable test databases and Vitest --testTimeout=120000 --hookTimeout=120000. No assertions, application deadlines or benchmark criteria changed. One group passed 159/159 including the two lab tests. The second passed 83/85. The third passed 44/44. The last group passed 12/12 including the restore drill after providing age 1.2.1 on PATH. The two remaining failures were a source read timeout and the dense graph test's fixed 30-second deadline. The retrieval test passed in a two-test run under reduced load. The dense graph test passed with the original deadline over the PostgreSQL Unix socket, in a 20.44-second invocation.
- Browser suites were outside this lab-only diff. No model quality, claim verification by a reader, private-data behavior, latency SLO, independent external holdout or deployment approval is inferred. The [internal review](REVIEW.md) covers its listed source snapshot only. Designated review remains pending.

For the local selector experiment, use the [runbook](RUNBOOK.md). To rebuild the standalone interactive table from any completed run, use leaderboard.py on its leaderboard.json and open the output HTML locally.
